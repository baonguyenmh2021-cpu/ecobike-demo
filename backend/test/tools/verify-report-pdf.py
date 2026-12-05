"""Verify/render actual UC45 integration PDF against captured API/XLSX values.

Requires local PyMuPDF; run after report-export.integration.test.cjs from repo root.
No database or network access. Outputs ignored visual QA artifacts.
"""
import json
from pathlib import Path
import fitz

root = Path('test-results/uc45-files')
expected = json.loads((root / 'expected.json').read_text(encoding='utf-8'))
doc = fitz.open(root / 'finance.pdf')
text = '\n'.join(page.get_text() for page in doc)
flat = ''.join(text.split())
for value in [expected['from'], expected['to'], expected['net'], expected['cost'],
              'CURRENT_BALANCE', 'Chưa xác định', *expected['codes']]:
    assert ''.join(value.split()) in flat, f'Missing API/XLSX value: {value}'
for index, page in enumerate(doc):
    for word in page.get_text('words'):
        assert word[0] >= 0 and word[2] <= page.rect.width + 1
        assert word[1] >= 0 and word[3] <= page.rect.height + 1
    assert f'{index+1}/{len(doc)}' in page.get_text()
    page.get_pixmap(matrix=fitz.Matrix(1.2, 1.2)).save(root / f'release-page-{index+1}.png')
contact = fitz.open()
for start in range(0, len(doc), 4):
    page = contact.new_page(width=1684, height=1190)
    for j in range(4):
        if start + j < len(doc):
            page.show_pdf_page(fitz.Rect((j % 2)*842, (j//2)*595,
                                         (j % 2+1)*842, (j//2+1)*595), doc, start+j)
for index, page in enumerate(contact):
    page.get_pixmap(matrix=fitz.Matrix(.8, .8)).save(root / f'release-contact-{index+1}.png')
print(json.dumps({'pages':len(doc), 'apiXlsxPdfParity':True, 'codes':len(expected['codes']),
                  'vietnamese':True, 'boundsAndPageNumbers':True}))
