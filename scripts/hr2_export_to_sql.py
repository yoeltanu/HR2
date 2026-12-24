#!/usr/bin/env python3
"""Ubah ekspor CSV spreadsheet HR 2.0 menjadi berkas SQL impor untuk Supabase Rekrutmen.

Pakai:  python3 hr2_export_to_sql.py --in <folder CSV> --out <folder baru> [--max-kb 200]
Input:  Candidates.csv (wajib), Settings.csv, AdminUsers.csv  (File > Download > CSV, per tab).
        Jangan memakai XLSX: sel XLSX dipotong di 32.767 karakter.
Output: 01_accounts.sql, 02_settings.sql, 03_results_NNN.sql, verify.sql
Password tidak pernah dicetak atau ditulis; yang ditulis hanya hash scrypt.
Hanya pustaka standar Python 3.
"""
import argparse, base64, csv, hashlib, json, os, re, secrets, sys

COLUMNS = ["candidate_id", "created_at", "full_name", "whatsapp", "email", "position_applied", "domicile", "age",
           "education", "last_experience", "source", "assessment_level", "disc_type", "disc_fit_score", "iq_score",
           "iq_fit_score", "combined_score", "combined_category", "final_recommendation", "red_flags", "summary",
           "is_deleted", "deleted_at", "deleted_by", "full_record_json"]
ROLES = ("admin", "hrga", "superadmin")
BLOCKED = ("admin123", "admin", "password")
SCORES = ("disc_fit_score", "iq_score", "iq_fit_score", "combined_score")
TAG = "$hr2data$"


def read(folder, name, required=False):
    path = os.path.join(folder, name + ".csv")
    if not os.path.exists(path):
        if required:
            sys.exit("Berkas tidak ada: " + path)
        print("PERINGATAN: %s.csv tidak ada, dilewati." % name)
        return []
    csv.field_size_limit(10 ** 8)
    with open(path, newline="", encoding="utf-8-sig") as handle:
        return [row for row in csv.DictReader(handle) if any((v or "").strip() for v in row.values())]


def literal(rows):
    text = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    if TAG in text:
        sys.exit("Data mengandung penanda " + TAG)
    return TAG + text + TAG + "::jsonb"


def scrypt_hash(password):
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1, dklen=64)
    return "$".join(["scrypt", "16384", "8", "1", base64.b64encode(salt).decode(), base64.b64encode(key).decode()])


def write(folder, name, text):
    with open(os.path.join(folder, name), "w", encoding="utf-8") as handle:
        handle.write(text)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--in", dest="source", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--max-kb", type=int, default=200)
    args = parser.parse_args()
    os.makedirs(args.out, mode=0o700, exist_ok=True)
    if os.listdir(args.out):
        sys.exit("Folder --out harus kosong: " + args.out)

    candidates = read(args.source, "Candidates", required=True)
    missing = [c for c in COLUMNS if candidates and c not in candidates[0]]
    if missing:
        sys.exit("Kolom Candidates hilang: " + ", ".join(missing))

    rows, seen, skipped, duplicates = [], {}, 0, 0
    for raw in candidates:
        row = {c: (raw.get(c) or "") for c in COLUMNS}
        for column in SCORES:  # CSV mengikuti locale sheet: "84,62" -> "84.62"
            if re.fullmatch(r"-?\d+,\d+", row[column]):
                row[column] = row[column].replace(",", ".")
        cid = row["candidate_id"]
        if not cid or cid.startswith("MAN-"):
            skipped += 1
            continue
        if cid in seen:
            duplicates += 1
            rows[seen[cid]] = row
        else:
            seen[cid] = len(rows)
            rows.append(row)

    batch, size, number = [], 0, 0
    def flush():
        nonlocal batch, size, number
        if batch:
            number += 1
            write(args.out, "03_results_%03d.sql" % number, "select public.hr2_import_legacy(%s);\n" % literal(batch))
            batch, size = [], 0
    for row in rows:
        length = len(json.dumps(row, ensure_ascii=False).encode())
        if size + length > args.max_kb * 1024:
            flush()
        batch.append(row)
        size += length
    flush()

    settings = [{"key": r.get("key") or "", "value": r.get("value") or ""} for r in read(args.source, "Settings")]
    if settings:
        write(args.out, "02_settings.sql", "select public.hr2_import_settings(%s);\n" % literal(settings))

    accounts, rejected = {}, []
    for raw in read(args.source, "AdminUsers"):
        name = (raw.get("username") or "").strip().lower()
        password = raw.get("password") or ""
        role = (raw.get("role") or "admin").strip().lower()
        if not name or name.startswith("@") or role not in ROLES or not password.strip() or password.strip().lower() in BLOCKED:
            rejected.append(name or "(tanpa username)")
            continue
        accounts[name] = {"username": name, "password_hash": scrypt_hash(password), "role": role,
                          "active": (raw.get("active") or "").strip().upper() != "FALSE"}  # aturan aplikasi lama
    if accounts:
        write(args.out, "01_accounts.sql", "select public.hr2_import_admin_users(%s);\n" % literal(list(accounts.values())))

    digests = {r["candidate_id"]: hashlib.md5(chr(31).join(r[c] for c in COLUMNS).encode()).hexdigest() for r in rows}
    checksum = hashlib.md5(",".join(k + ":" + digests[k] for k in sorted(digests)).encode()).hexdigest()
    deleted = sum(1 for r in rows if r["is_deleted"].upper() == "TRUE")
    readable = 0
    for row in rows:
        try:
            readable += isinstance(json.loads(row["full_record_json"]).get("candidate"), dict)
        except (ValueError, AttributeError):
            pass
    supers = sum(1 for a in accounts.values() if a["active"] and a["role"] == "superadmin")
    hrga = sum(1 for a in accounts.values() if a["active"] and a["role"] == "hrga")

    odd_dates = sum(1 for r in rows if not re.match(r"\d{4}-\d{2}-\d{2}T", r["created_at"]))
    ids = literal(sorted(digests))
    wanted_accounts = literal(list(accounts.values()))
    wanted_settings = literal(list({s["key"]: s for s in settings if s["key"]}.values()))
    write(args.out, "verify.sql", """-- Semua kolom "ok" harus true.
with ids as (select value as id from jsonb_array_elements_text(%s)),
legacy as (select l.* from public.hr2_legacy_results l join ids on ids.id = l.candidate_id)
select
  (select count(*) from legacy) = %d as ok_jumlah_baris,
  (select md5(string_agg(candidate_id || ':' || source_md5, ',' order by candidate_id collate "C")) from legacy) = '%s' as ok_isi_identik,
  (select count(*) from legacy where record is not null) = %d as ok_json_terbaca,
  (select count(*) from public.hr2_hidden_results h join ids on ids.id = h.candidate_id) >= %d as ok_status_terhapus,
  (select count(*) from public.hr2_admin_users where active and role = 'superadmin') >= 1 as ok_superadmin,
  (select count(*) from public.hr2_admin_users where active and role = 'hrga') >= 1 as ok_hrga,
  (select count(*) from public.hr2_settings) >= %d as ok_pengaturan,
  -- Baris yang sudah diubah lewat aplikasi (imported = false) boleh berbeda dari sumber.
  (select count(*) from jsonb_array_elements(%s) w left join public.hr2_admin_users u on u.username = w ->> 'username'
    where u.username is null or (u.imported and (u.password_hash, u.role, u.active)
      is distinct from (w ->> 'password_hash', w ->> 'role', (w ->> 'active')::boolean))) = 0 as ok_akun_identik,
  (select count(*) from jsonb_array_elements(%s) w left join public.hr2_settings s on s.key = w ->> 'key'
    where s.key is null or (s.imported and s.value is distinct from w ->> 'value')) = 0 as ok_pengaturan_identik;

-- Informasi rekonsiliasi (bukan lulus/gagal).
select
  (select count(*) from public.hr2_legacy_results) as data_lama,
  (select count(*) from public.hr2_hidden_results) as disembunyikan,
  (select count(*) from public.recruitment_test_results where test_type = 'hr2') as hasil_erp,
  (select count(*) from public.recruitment_test_results r join public.hr2_legacy_results l
     on l.candidate_id = coalesce(r.source_ref, r.id::text) where r.test_type = 'hr2') as erp_juga_di_data_lama,
  (select count(*) from (
     select coalesce(source_ref, id::text) as id from public.recruitment_test_results where test_type = 'hr2'
     union select candidate_id from public.hr2_legacy_results
   ) u where u.id not in (select candidate_id from public.hr2_hidden_results))
  + (select count(*) from public.hr2_manual_results where deleted_at is null) as tampil_di_dashboard;
""" % (ids, len(rows), checksum, readable, deleted, len({s["key"] for s in settings if s["key"]}), wanted_accounts, wanted_settings))

    print("Hasil psikotes : %d baris (%d ditandai terhapus, %d JSON terbaca, %d tidak)" % (len(rows), deleted, readable, len(rows) - readable))
    print("Dilewati       : %d tanpa ID / MAN-, %d ID ganda (baris terakhir dipakai)" % (skipped, duplicates))
    print("Pengaturan     : %d" % len(settings))
    print("Akun           : %d diimpor (superadmin aktif %d, HRGA aktif %d)" % (len(accounts), supers, hrga))
    if odd_dates:
        print("PERINGATAN: %d baris created_at bukan format ISO (periksa format kolom di sheet)" % odd_dates)
    if rejected:
        print("Akun DITOLAK (password kosong/bawaan atau role tidak sah): " + ", ".join(rejected))
    print("Berkas SQL     : %d batch hasil di %s" % (number, args.out))


if __name__ == "__main__":
    main()
