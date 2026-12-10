"""Upload converted covers through the app's own endpoint and print the SQL.

Goes through POST /api/upload/cover rather than writing into the Docker volume
directly, so the upload path the librarians actually use is the one that gets
exercised — and the files land with the same naming and permissions as any
other upload.

The cover is then set on the EDITION, not the holding. handlers/browse.go takes
a card's cover from the edition and falls back to the holding, and Book's
AfterFind does the same, so one edition row covers every branch that stocks the
title instead of needing to be redone per copy.

    python tools/cover-import/upload.py <covers-dir> <manifest.csv> <base-url>

Credentials come from the environment, never the command line:
    COVER_USER, COVER_PASS
"""
import csv
import io
import json
import os
import sys
import urllib.request

BOUNDARY = '----coverimport7f3a2b'


def post_json(base, path, payload, token=None):
    data = json.dumps(payload).encode()
    req = urllib.request.Request(base + path, data=data, method='POST')
    req.add_header('Content-Type', 'application/json')
    if token:
        req.add_header('Authorization', 'Bearer ' + token)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def post_file(base, path, token, filename, blob):
    body = b''.join([
        f'--{BOUNDARY}\r\n'.encode(),
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'.encode(),
        b'Content-Type: image/webp\r\n\r\n',
        blob,
        f'\r\n--{BOUNDARY}--\r\n'.encode(),
    ])
    req = urllib.request.Request(base + path, data=body, method='POST')
    req.add_header('Content-Type', f'multipart/form-data; boundary={BOUNDARY}')
    req.add_header('Authorization', 'Bearer ' + token)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def main():
    covers, manifest, base = sys.argv[1], sys.argv[2], sys.argv[3].rstrip('/')
    user, password = os.environ['COVER_USER'], os.environ['COVER_PASS']

    token = post_json(base, '/api/login', {'email': user, 'password': password})['token']

    rows = list(csv.DictReader(io.open(manifest, encoding='utf-8')))
    out = []
    for row in rows:
        call_no = row['call_no']
        local = os.path.join(covers, call_no.lower() + '.webp')
        if not os.path.exists(local):
            print(f'SKIP {call_no}: no converted file')
            continue
        with open(local, 'rb') as fh:
            blob = fh.read()
        res = post_file(base, '/api/upload/cover', token, call_no.lower() + '.webp', blob)
        out.append((call_no, res['url']))
        print(f'{call_no:<12} {len(blob) / 1024:>6.1f}K  {res["url"]}')

    # Written as a file for psql -f rather than passed with -c: only ASCII ends
    # up in here, but the project has been bitten by inline SQL before.
    with io.open(os.path.join(covers, 'set-covers.sql'), 'w',
                 encoding='utf-8', newline='\n') as fh:
        fh.write('BEGIN;\n')
        for call_no, url in out:
            fh.write(
                'UPDATE editions SET cover_url = '
                f"'{url}' WHERE id = "
                f"(SELECT edition_id FROM books WHERE call_no = '{call_no}');\n"
            )
        fh.write(
            "SELECT count(*) AS editions_with_cover FROM editions "
            "WHERE COALESCE(cover_url,'') <> '';\n"
        )
        fh.write('COMMIT;\n')
    print(f'\n{len(out)} uploaded; SQL written to {os.path.join(covers, "set-covers.sql")}')


if __name__ == '__main__':
    main()
