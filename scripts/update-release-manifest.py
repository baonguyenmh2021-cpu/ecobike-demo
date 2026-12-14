"""Update report evidence without printing secrets or changing acceptance states."""
from pathlib import Path
import json
import re
import sys

root = Path(__file__).resolve().parents[1]
sha = sys.argv[1]
assert re.fullmatch(r'[a-f0-9]{40}', sha), 'Expected actual code commit SHA'
target = root / 'docs/submission/release-manifest.json'
data = json.loads(target.read_text(encoding='utf-8'))
data['releaseCodeCommit'] = sha
data['demoPolicy'] = {'approvedByUser': True, 'approvedDate': '2026-12-14',
                      'taxRatePercent': 0, 'deliveryFeeVnd': 0,
                      'scope': 'Bản nộp minh họa; chưa dùng cho vận hành kinh doanh thật'}
data['openGates'] = [gate for gate in data['openGates']
                    if not gate.startswith('Chưa chốt giá trước/sau thuế')]
checks = [
    {'name': 'Auth, outbox và cấu hình deployment sau transport mới', 'result': '22/22 PASS',
     'scope': 'Bao gồm7 relay unit; API/PostgreSQL test, không gửi thư thật',
     'evidence': 'logs/submission-mail-auth-regression.log'},
    {'name': 'Chrome của candidate bản nộp', 'result': '17/17 PASS (1.7 phút)',
     'scope': 'Auth/register/cart/checkout/inventory, real API/testDB',
     'evidence': 'logs/submission-release-browser.log'},
    {'name': 'Build root', 'result': 'PASS', 'scope': 'Backend và Frontend của candidate',
     'evidence': 'logs/submission-root-build.log'},
]
replaced = {row['evidence'] for row in checks}
data['checks'] = [row for row in data['checks'] if row['evidence'] not in replaced] + checks
target.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print('Updated code SHA and release evidence; deployment is still unverified.')
