# Sandbox only: an OpenAI-style chat server on transformers (+ an optional PEFT adapter), CPU, streamed.
# python serve.py --model DIR [--adapter DIR] [--port 8091]
import argparse, json, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, TextIteratorStreamer

p = argparse.ArgumentParser()
p.add_argument('--model', required=True); p.add_argument('--adapter'); p.add_argument('--port', type=int, default=8091)
p.add_argument('--name', default='gemma-3-1b'); p.add_argument('--threads', type=int, default=4)
a = p.parse_args()
torch.set_num_threads(a.threads)
tok = AutoTokenizer.from_pretrained(a.model)
model = AutoModelForCausalLM.from_pretrained(a.model, torch_dtype=torch.bfloat16)
if a.adapter:
    from peft import PeftModel
    model = PeftModel.from_pretrained(model, a.adapter)
    model = model.merge_and_unload()
model.eval()
lock = threading.Lock()  # one generation at a time

class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *args): pass
    def do_GET(self):
        body = json.dumps({'status': 'ok'} if self.path == '/health' else {'data': [{'id': a.name}]}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers.get('content-length', 0))) or b'{}')
        msgs = req['messages']
        ids = tok.apply_chat_template(msgs, add_generation_prompt=True, return_tensors='pt', return_dict=True)
        n_in = ids['input_ids'].shape[1]
        max_new = int(req.get('max_tokens') or 512)
        temp = req.get('temperature')
        gen = dict(**ids, max_new_tokens=max_new, do_sample=bool(temp and temp > 0))
        if gen['do_sample']: gen['temperature'] = float(temp)
        rid = f'chatcmpl-{uuid.uuid4().hex}'
        def chunk(delta, finish=None):
            return {'id': rid, 'object': 'chat.completion.chunk', 'created': int(time.time()), 'model': a.name, 'choices': [{'index': 0, 'delta': delta, 'finish_reason': finish}]}
        with lock:
            if not req.get('stream'):
                with torch.no_grad(): out = model.generate(**gen)
                new = out[0][n_in:]
                text = tok.decode(new, skip_special_tokens=True)
                finish = 'length' if len(new) >= max_new else 'stop'
                body = json.dumps({'id': rid, 'object': 'chat.completion', 'model': a.name, 'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': text}, 'finish_reason': finish}], 'usage': {'prompt_tokens': n_in, 'completion_tokens': len(new), 'total_tokens': n_in + len(new)}}).encode()
                self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(body))); self.end_headers(); self.wfile.write(body); return
            streamer = TextIteratorStreamer(tok, skip_prompt=True, skip_special_tokens=True)
            counter = {'n': 0}
            class Count:
                def put(self, v): counter['n'] += v.numel() if v.dim() == 1 else v.shape[-1]
                def end(self): pass
            def run():
                with torch.no_grad(): model.generate(**gen, streamer=streamer)
            t = threading.Thread(target=run); t.start()
            self.send_response(200); self.send_header('content-type', 'text/event-stream'); self.send_header('cache-control', 'no-cache'); self.end_headers()
            def send(obj): self.wfile.write(f'data: {json.dumps(obj) if not isinstance(obj, str) else obj}\n\n'.encode()); self.wfile.flush()
            text = ''
            try:
                send(chunk({'role': 'assistant', 'content': ''}))
                for piece in streamer:
                    if piece: text += piece; send(chunk({'content': piece}))
                t.join()
                n_out = len(tok(text, add_special_tokens=False)['input_ids'])
                send(chunk({}, 'length' if n_out >= max_new else 'stop'))
                if (req.get('stream_options') or {}).get('include_usage'):
                    send({'id': rid, 'object': 'chat.completion.chunk', 'model': a.name, 'choices': [], 'usage': {'prompt_tokens': n_in, 'completion_tokens': n_out, 'total_tokens': n_in + n_out}})
                send('[DONE]')
            except (BrokenPipeError, ConnectionResetError):
                t.join()

print(f'serving {a.name} on 127.0.0.1:{a.port}', flush=True)
ThreadingHTTPServer(('127.0.0.1', a.port), H).serve_forever()
