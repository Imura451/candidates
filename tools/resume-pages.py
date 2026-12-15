# -*- coding: utf-8 -*-
"""履歴書PDFを、ページごとのJPEGにする（resume-lock.js から呼ばれます）。

  python -I tools\\resume-pages.py <PDFのパス> <書き出し先フォルダ>

書き出し先に p1.jpg, p2.jpg … を作り、ページ数を1行で表示します。
横幅はおよそ1240px（A4を150dpi相当）。スマートフォンで拡大しても読める大きさです。
"""
import os
import sys

import pymupdf

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
doc = pymupdf.open(src)
for i, pg in enumerate(doc):
    zoom = 1240 / max(pg.rect.width, 1)
    if pg.rect.width > pg.rect.height:          # 横長のページは長い辺を抑える
        zoom = 1600 / pg.rect.width
    pix = pg.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    pix.save(os.path.join(out, 'p%d.jpg' % (i + 1)), jpg_quality=72)
print(doc.page_count)
