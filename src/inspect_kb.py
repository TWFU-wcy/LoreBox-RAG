# -*- coding: utf-8 -*-
import os
import numpy as np
from bs4 import BeautifulSoup

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(BASE, "web", "index.html"), "r", encoding="utf-8") as f:
    html = f.read()

soup = BeautifulSoup(html, "html.parser")
main = soup.find(id="mainContent")
cards = main.select(".module-card")
els = []
for c in cards:
    els.extend(c.select("[data-searchable='1']"))
vecs = np.fromfile(os.path.join(BASE, "web", "assets", "doc_embeddings_int8.bin"), dtype=np.int8)
print("DOM searchable count:", len(els))
print("doc_embeddings_int8 rows:", len(vecs) // 512, "rem:", len(vecs) % 512)
print("Last module-card id:", cards[-1].get("id"), "cat:", cards[-1].get("data-cat"))
sidebar = soup.find(id="sidebar")
links = sidebar.select(".nav-link")
print("Last nav-link:", str(links[-1]))
print("Sample QA block HTML:", str(cards[-1].select("[data-searchable='1']")[0])[:400])
