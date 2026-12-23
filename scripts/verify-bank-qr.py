"""Read-only QR release check; requires the locally installed OpenCV decoder."""
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import cv2


def tlv(value):
    result = {}
    cursor = 0
    while cursor < len(value):
        header = value[cursor:cursor + 4]
        assert len(header) == 4 and header.isdigit(), 'Invalid TLV header'
        tag, length = header[:2], int(header[2:])
        cursor += 4
        assert tag not in result and cursor + length <= len(value), 'Invalid TLV length/tag'
        result[tag] = value[cursor:cursor + length]
        cursor += length
    return result


def main():
    image_path = Path(sys.argv[1] if len(sys.argv) > 1 else
                      'frontend/src/assets/payments/bidv-qr.png')
    raw = image_path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == 'd5b35c763c2df6003aa2b00282fd41cb4d709996c2f055f235a8fd4052293f66', 'Image bytes changed'
    image = cv2.imread(str(image_path))
    assert image is not None and image.shape[:2] == (860, 701), 'Unexpected image dimensions'
    payload, points, _ = cv2.QRCodeDetector().detectAndDecode(image)
    assert payload and points is not None, 'QR could not be decoded'
    fields = tlv(payload)
    assert fields['00'] == '01' and fields['01'] == '11', 'Not the approved fixed QR'
    merchant = tlv(fields['38'])
    assert merchant['00'] == 'A000000727' and merchant['02'] == 'QRIBFTTA', 'Unexpected receiving scheme'
    account = tlv(merchant['01'])
    assert account['00'] == '970418' and account['01'] == '8893454322', 'Receiving account mismatch'
    assert fields['53'] == '704' and fields['58'] == 'VN', 'Unexpected currency/country'
    assert '54' not in fields and '62' not in fields, 'QR unexpectedly embeds a fixed amount/memo'
    assert payload[-8:-4] == '6304' and len(fields['63']) == 4, 'Invalid CRC field'
    crc = 0xFFFF
    for octet in payload[:-4].encode('ascii'):
        crc ^= octet << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    assert f'{crc:04X}' == fields['63'], 'CRC does not match'
    print(json.dumps({
        'checkedAt': datetime.now(timezone.utc).isoformat(),
        'image': str(image_path).replace('\\', '/'), 'sha256': digest,
        'width': 701, 'height': 860, 'bytes': len(raw),
        'decoder': f'OpenCV {cv2.__version__}', 'decoded': True,
        'bankBin': account['00'], 'receivingAccountMatchesApproved': True,
        'fixedQr': True, 'currency': 'VND', 'embeddedAmount': False,
        'embeddedMemo': False, 'crcValid': True,
        'nameSource': 'user-supplied image; no bank account-name API lookup',
        'paymentInitiated': False,
        'provenance': 'User-supplied image recovered from clipboard as lossless PNG; no crop or QR regeneration',
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
