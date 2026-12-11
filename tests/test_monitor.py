#!/usr/bin/env python3
import json, os, pathlib, subprocess, tempfile, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
MON=ROOT/'root/usr/libexec/ai-monitor'
FAKE='''#!/bin/sh
case "$*" in
 *chatgpt.com*) code=000; rc=6;;
 *qwen.ai*) code=401; rc=0;;
 *claude.ai*) code=403; rc=0;;
 *gemini.google.com*) code=302; rc=0;;
 *grok.com*) code=000; rc=28;;
 *chat.deepseek.com*) code=503; rc=0;;
 *perplexity.ai*) code=404; rc=0;;
 *) code=200; rc=0;;
esac
if [ "$rc" = 6 ]; then printf '%s 0 0 0 0 0.1' "$code"; else printf '%s 0.010 0.030 0.080 0.130 0.200' "$code"; fi
exit "$rc"
'''
class Monitor(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(); self.p=pathlib.Path(self.tmp.name); self.bin=self.p/'bin'; self.bin.mkdir(); self.d=self.p/'runtime'; self.env=dict(os.environ,PATH=str(self.bin)+':'+os.environ['PATH'],AIM_RUNTIME=str(self.d),AIM_RETRY_DELAY='0'); self.fake('curl',FAKE);self.fake('uci','#!/bin/sh\nexit 1\n')
 def tearDown(self): self.tmp.cleanup()
 def fake(self,name,code):
  p=self.bin/name;p.write_text(code);p.chmod(0o755)
 def run_cycle(self):
  subprocess.run(['busybox','ash',str(MON)],env=self.env,check=True,timeout=15); return json.loads((self.d/'results.json').read_text())
 def test_classification_retry_and_scope(self):
  r=self.run_cycle(); self.assertEqual(r['scope'],'router'); self.assertEqual(len(r['services']),10)
  s={x['id']:x for x in r['services']}; expected={'chatgpt':'dns_error','qwen':'auth','claude':'restricted','gemini':'redirect','grok':'timeout','deepseek':'server_error','perplexity':'client_error','kimi':'https','control1':'https','control2':'https'}
  self.assertEqual(s['kimi']['host'],'www.kimi.com')
  self.assertEqual(s['qwen']['host'],'qwen.ai')
  self.assertEqual({k:v['state'] for k,v in s.items()},expected)
  self.assertEqual(s['qwen']['attempt'],1);self.assertEqual(s['chatgpt']['attempt'],2);self.assertEqual(s['chatgpt']['first'],'dns_error');self.assertEqual(s['qwen']['http'],401);self.assertEqual(r['egress']['ip'],'')
  for service in ('claude','gemini','deepseek','perplexity'):
   self.assertEqual(s[service]['attempt'],1,service+' HTTP response must not be retried')
 def test_timings(self):
  s=self.run_cycle()['services'][0]; self.assertEqual(s['dns'],10); self.assertIn(s['tcp'],[19,20]);self.assertEqual(s['tls'],50);self.assertEqual(s['ttfb'],50);self.assertEqual(s['total'],200)
 def test_stale_lock_and_history(self):
  self.d.mkdir();(self.d/'lock').mkdir();(self.d/'running').write_text('123');(self.d/'history.log').write_text('1|{}\n'); self.run_cycle(); self.run_cycle(); self.assertFalse((self.d/'running').exists()); lines=(self.d/'history.log').read_text().splitlines();self.assertEqual(len(lines),2); self.assertEqual(json.loads(lines[0].split('|',1)[1])['chatgpt'],'dns_error')
 def test_transient_recovery(self):
  counter=self.p/'counter'; self.fake('curl',FAKE.replace('*chatgpt.com*) code=000; rc=6;;',f'*chatgpt.com*) if [ -f "{counter}" ]; then code=200;rc=0; else touch "{counter}";code=000;rc=6;fi;;')); s=next(x for x in self.run_cycle()['services'] if x['id']=='chatgpt'); self.assertEqual((s['first'],s['state'],s['attempt']),('dns_error','https',2))
 def test_http_rate_limit_is_not_retried(self):
  self.fake('curl',FAKE.replace('code=503; rc=0','code=429; rc=0')); s=next(x for x in self.run_cycle()['services'] if x['id']=='deepseek'); self.assertEqual((s['state'],s['attempt']),('rate_limit',1))
 def test_http_status_survives_body_transfer_error(self):
  self.fake('curl',FAKE.replace('code=403; rc=0','code=200; rc=18')); s=next(x for x in self.run_cycle()['services'] if x['id']=='claude'); self.assertEqual((s['state'],s['attempt']),('https',1))
 def test_tls_and_body_limit(self):
  self.fake('curl',FAKE.replace('code=000; rc=6','code=000; rc=60').replace('code=403; rc=0','code=200; rc=63'));s={x['id']:x for x in self.run_cycle()['services']};self.assertEqual(s['chatgpt']['state'],'tls_error');self.assertEqual(s['claude']['state'],'https')
 def test_egress_opt_in_and_sanitization(self):
  self.fake('uci','#!/bin/sh\necho 1\n');self.fake('curl',FAKE.replace('case "$*" in','case "$*" in\n *"--max-filesize 4096"*) for last do :; done; printf \'ip=203.0.113.1\\nloc=DE\\n\' > "$last";exit 0;;'));self.assertEqual(self.run_cycle()['egress'],{'ip':'203.0.113.1','country':'DE'})
if __name__=='__main__': unittest.main(verbosity=2)
