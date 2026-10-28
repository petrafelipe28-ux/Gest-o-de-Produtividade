"""Execute the production Lua script locally; no Redis/Firebase connection."""
import ctypes
import ctypes.util
import pathlib
import re
import unittest

library = ctypes.util.find_library('lua5.4')

@unittest.skipUnless(library, 'Lua 5.4 shared library unavailable')
class SnapshotTest(unittest.TestCase):
    def run_lua(self, assertions, script_name="SAVE_BASE_IF_CHANGED"):
        lua = ctypes.CDLL(library)
        lua.luaL_newstate.restype = ctypes.c_void_p
        lua.luaL_openlibs.argtypes = [ctypes.c_void_p]
        lua.luaL_loadstring.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        lua.lua_pcallk.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_longlong, ctypes.c_void_p]
        lua.lua_tolstring.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
        lua.lua_tolstring.restype = ctypes.c_char_p
        lua.lua_close.argtypes = [ctypes.c_void_p]
        source = (pathlib.Path(__file__).parent.parent / 'server/redis.ts').read_text()
        script = re.search(rf'const {script_name} = `(.*?)`;', source, re.S).group(1)
        program = '''
local data, writes, ttl = {}, 0, {}
redis = {call = function(cmd, key, value)
  if cmd == 'GET' then return data[key] end
  if cmd == 'SET' then data[key] = value; ttl[key] = nil; writes = writes + 1; return 'OK' end
  if cmd == 'TTL' then return ttl[key] or (data[key] and -1 or -2) end
  if cmd == 'EXPIRE' then ttl[key] = tonumber(value); return 1 end
  if cmd == 'PERSIST' then ttl[key] = nil; return 1 end
  error('Unexpected command: '..cmd)
end}
KEYS = {'base', 'backup'}
local function save(value)
  ARGV = {value}
  return (function()
''' + script + '\nend)()\nend\n' + assertions
        state = lua.luaL_newstate()
        try:
            lua.luaL_openlibs(state)
            status = lua.luaL_loadstring(state, program.encode())
            if status == 0:
                status = lua.lua_pcallk(state, 0, 0, 0, 0, None)
            self.assertEqual(status, 0, lua.lua_tolstring(state, -1, None))
        finally:
            lua.lua_close(state)

    def test_alias_expiry_preserves_existing_deadlines_and_canonical_keys(self):
        self.run_lua("""
KEYS = {'caixa:code:1', 'caixa:cx_2', 'upstash:caixas_base', 'caixa:gone'}
data['caixa:code:1'] = 'box'; data['caixa:cx_2'] = 'box'
data['upstash:caixas_base'] = 'base'; ttl['caixa:cx_2'] = 123
assert(save('172800') == 1)
assert(ttl['caixa:code:1'] == 172800 and ttl['caixa:cx_2'] == 123)
assert(ttl['upstash:caixas_base'] == nil and ttl['caixa:gone'] == nil)
assert(save('172800') == 0)
""", 'EXPIRE_LEGACY_CAIXAS')

    def test_unchanged_preserves_backup_and_removes_ttl(self):
        self.run_lua("""
data.base = '[{"caixa":"1"}]'; data.backup = 'older'; ttl.base = 40
assert(save(data.base) == 0)
assert(writes == 0 and data.backup == 'older' and ttl.base == nil)
""")

    def test_changed_rotates_one_backup(self):
        self.run_lua("""
local old = '[{"caixa":"1"}]'; local new = '[{"caixa":"2"}]'
data.base = old; data.backup = 'older'
assert(save(new) == 1)
assert(data.base == new and data.backup == old and writes == 2)
assert(save(new) == 0 and data.backup == old and writes == 2)
""")

    def test_missing_or_empty_base_preserves_backup(self):
        self.run_lua("""
data.backup = 'older'
assert(save('[{"caixa":"1"}]') == 1 and writes == 1)
data.base = '[]'
assert(save('[{"caixa":"2"}]') == 1 and data.backup == 'older' and writes == 2)
""")

if __name__ == '__main__':
    unittest.main()
