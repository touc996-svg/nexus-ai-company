"""One bounded streaming utterance; binary PCM16 input framed by Node."""
import json, struct, sys
from pathlib import Path
import sherpa_onnx

p = Path(sys.argv[1])
r = sherpa_onnx.OnlineRecognizer.from_transducer(
    tokens=str(p / 'tokens.txt'),
    encoder=str(next(p.glob('encoder*.int8.onnx'))),
    decoder=str(next(p.glob('decoder*.int8.onnx'))),
    joiner=str(next(p.glob('joiner*.int8.onnx'))),
    num_threads=2, sample_rate=16000, feature_dim=80,
    decoding_method='greedy_search', provider='cpu')
s = r.create_stream()
def emit(kind, text=''):
    print(json.dumps({'type':kind,'text':text[:2000]}), flush=True)
emit('ready')
previous = ''
while True:
    header = sys.stdin.buffer.read(4)
    if len(header) != 4: break
    n = struct.unpack('<I', header)[0]
    if n > 16384 or n % 2: raise ValueError('invalid frame')
    if n == 0:
        s.accept_waveform(16000, [0.0]*8000)
        s.input_finished()
    else:
        data = sys.stdin.buffer.read(n)
        if len(data) != n: break
        s.accept_waveform(16000, [v[0]/32768 for v in struct.iter_unpack('<h',data)])
    while r.is_ready(s): r.decode_stream(s)
    text = r.get_result(s)
    if n == 0:
        emit('final', text)
        break
    if text != previous:
        emit('partial', text)
        previous = text
