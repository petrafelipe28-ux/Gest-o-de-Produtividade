"""Execute production Lua in isolated Lua 5.4 with a deterministic Redis adapter. No cloud I/O."""
import ctypes, ctypes.util, pathlib, re, unittest
library=ctypes.util.find_library('lua5.4')
ROOT=pathlib.Path(__file__).parent.parent
@unittest.skipUnless(library,'Lua 5.4 shared library unavailable')
class PrimaryTest(unittest.TestCase):
 def run_lua(self, assertions, module='server/redisPrimaryCaixas.ts', name='COMMIT_PRIMARY_CAIXAS'):
  lua=ctypes.CDLL(library);lua.luaL_newstate.restype=ctypes.c_void_p
  lua.luaL_openlibs.argtypes=[ctypes.c_void_p];lua.luaL_loadstring.argtypes=[ctypes.c_void_p,ctypes.c_char_p]
  lua.lua_pcallk.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_longlong,ctypes.c_void_p]
  lua.lua_tolstring.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_void_p];lua.lua_tolstring.restype=ctypes.c_char_p;lua.lua_close.argtypes=[ctypes.c_void_p]
  source=(ROOT/module).read_text();script=re.search(r'const '+name+r'\s*=\s*`(.*?)`;',source,re.S).group(1)
  adapter='''
unpack=table.unpack
local data,writes,failWrite={base={__revision='official',__count='0'}},0,false
local decoded={rows={{id='cx_1',caixa='1',pedido='order',itens=7,data_captacao='2026-12-14T00:00:00Z'}},receipt={fingerprint='fp',baseRevision='official'}}
cjson={decode=function(s) assert(decoded[s],'Unexpected JSON token');return decoded[s] end,encode=function(item)return 'encoded:'..item.caixa end}
local function len(t)local n=0;for _ in pairs(t or {}) do n=n+1 end;return n end
redis={call=function(command,key,...)
 local a={...};local value=data[key]
 if command=='TYPE' then return {ok=not value and 'none' or type(value)=='table' and 'hash' or 'string'} end
 if command=='TTL' then return value and -1 or -2 end
 if command=='HGET' then return value and value[a[1]] end
 if command=='HLEN' then return len(value) end
 if command=='HEXISTS' then return value and value[a[1]] and 1 or 0 end
 if command=='HSET' then
  if failWrite then error('OOM simulated before atomic HSET') end
  value=value or {};data[key]=value;for i=1,#a,2 do value[a[i]]=a[i+1] end;writes=writes+1;return 1
 end
 if command=='HINCRBY' then value=value or {};data[key]=value;value[a[1]]=tonumber(value[a[1]] or 0)+tonumber(a[2]);writes=writes+1;return value[a[1]] end
 if command=='EXPIRE' then return 1 end
 error('Unexpected command '..command)
end}
KEYS={'base','primary','primary'};ARGV={'fp','official','','rows','receipt','new-revision'}
local function execute()
'''
  program=adapter+script+'\nend\n'+assertions
  state=lua.luaL_newstate()
  try:
   lua.luaL_openlibs(state);status=lua.luaL_loadstring(state,program.encode())
   if status==0:status=lua.lua_pcallk(state,0,0,0,0,None)
   self.assertEqual(status,0,lua.lua_tolstring(state,-1,None))
  finally:lua.lua_close(state)
 def test_atomic_commit_receipt_and_metadata_replay(self):
  self.run_lua("""
local r=execute();assert(r[1]=='committed' and writes==1)
assert(data.primary['box:1']=='encoded:1' and data.primary['receipt:fp']=='receipt')
assert(data.primary.__count=='1' and data.primary.__receipts=='1' and data.primary.__source_revision=='official')
assert(data.base.__count=='0' and data.base.__revision=='official')
assert(execute()[1]=='replay' and writes==1)
""")
 def test_concurrent_revision_change_and_wrong_type_have_no_partial_writes(self):
  self.run_lua("""
ARGV[2]='outdated';assert(execute()[2]=='BASE_CHANGED' and writes==0)
ARGV[2]='official';data.primary='wrong';assert(execute()[2]=='WRONG_TYPE' and writes==0)
""")
 def test_incomplete_baseline_and_duplicate_input_block_before_writes(self):
  self.run_lua("""
data.base.__count='2';assert(execute()[2]=='BASE_INCOMPLETE' and writes==0)
data.base.__count='0';decoded.rows[2]=decoded.rows[1];assert(execute()[2]=='DUPLICATE_INPUT' and writes==0)
""")
 def test_same_order_multiple_boxes_is_valid(self):
  self.run_lua("""
decoded.rows[2]={id='cx_2',caixa='2',pedido='order',itens=2}
assert(execute()[1]=='committed' and data.primary.__count=='2' and writes==1)
""")
 def test_failed_atomic_hset_has_no_saved_row_or_receipt_then_retry_succeeds(self):
  self.run_lua("""
failWrite=true;assert(not pcall(execute));assert(data.primary==nil and writes==0)
failWrite=false;assert(execute()[1]=='committed' and writes==1)
""")
 def test_second_commit_counts_rows_and_receipts_separately(self):
  self.run_lua("""
assert(execute()[1]=='committed');ARGV={'fp2','official','new-revision','rows','receipt','next'}
decoded.receipt={fingerprint='fp2',baseRevision='official'};decoded.rows={{id='cx_2',caixa='2',pedido='order',itens=3}}
assert(execute()[1]=='committed');assert(data.primary.__count=='2' and data.primary.__receipts=='2' and writes==2)
ARGV={'fp3','official','new-revision','rows','receipt','again'};assert(execute()[2]=='CONCURRENT_IMPORT' and writes==2)
""")
 def test_budget_ledger_rejects_before_mutation_and_never_overruns_reserve(self):
  self.run_lua("""
KEYS={'monthly','daily'};ARGV={'redis','381835','0','256','475000','6500'}
assert(execute()[1]=='reserved' and data.monthly.redis==256)
ARGV[4]='7000';assert(execute()[1]=='blocked' and data.monthly.redis==256)
ARGV[4]='500';ARGV[5]='382000';assert(execute()[1]=='blocked' and data.monthly.redis==256)
""",'server/resourceBudgetManager.ts','RESERVE_RESOURCE_BUDGET')
if __name__=='__main__':unittest.main()
