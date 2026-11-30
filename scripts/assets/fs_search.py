# Search Freesound (CC0 filter) via its public HTML pages; verify license on each sound page.
import sys, re, subprocess, html, urllib.parse
q = sys.argv[1]
n = int(sys.argv[2]) if len(sys.argv) > 2 else 6
url = "https://freesound.org/search/?q=" + urllib.parse.quote_plus(q) + "&f=license:%22Creative+Commons+0%22"
h = subprocess.run(["curl", "-s", "-m", "25", url], capture_output=True, text=True).stdout
mp3s = []
for u in re.findall(r'data-mp3="(https://cdn\.freesound\.org/previews/\d+/(\d+)_\d+-lq\.mp3)"', h):
    if u not in mp3s: mp3s.append(u)
for (u, sid) in mp3s[:n]:
    page = subprocess.run(["curl", "-s", "-m", "25", f"https://freesound.org/s/{sid}/", "-L"], capture_output=True, text=True).stdout
    title = re.search(r"<title>(.*?)</title>", page, re.S)
    lic = "CC0" if re.search(r"creativecommons\.org/publicdomain/zero", page) else "NOT-CC0?"
    dur = re.search(r'Duration</dt>\s*<dd[^>]*>([^<]+)<', page) or re.search(r'(\d+:\d+\.\d+)', page)
    print(f"{sid}\t{lic}\t{dur.group(1).strip() if dur else '?'}\t{html.unescape(title.group(1).strip()) if title else ''}\t{u.replace('-lq.mp3','-hq.mp3')}")
