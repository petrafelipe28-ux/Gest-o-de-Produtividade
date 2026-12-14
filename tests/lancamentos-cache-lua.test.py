"""Execute the publication Lua locally, without Redis/Firebase credentials."""
import ctypes
import ctypes.util
import pathlib
import re
import unittest

library = ctypes.util.find_library('lua5.4')

@unittest.skipUnless(library, 'Lua 5.4 unavailable')
class PublicationTest(unittest.TestCase):
    def test_compare_publish_and_retention(self):
        source = (pathlib.Path(__file__).parent.parent / 'server/lancamentosCache.ts').read_text()
        script = re.search(r'const PUBLISH = `(.*?)`;', source, re.S).group(1)
        program = '''
local data = {manifest='old', legacy='rows', obsolete='old rows', shared='same rows', fresh='new rows'}
local ttl = {shared=42, fresh=604800}
cjson = {decode = function(value)
  if value == 'old' then return {parts={{key='obsolete'},{key='shared'}}} end
  if value == 'next' then return {parts={{key='shared'},{key='fresh'}}} end
  error('Unexpected manifest')
end}
redis = {call = function(cmd,key,value)
  if cmd == 'GET' then return data[key] end
  if cmd == 'SET' then data[key]=value; ttl[key]=nil; return 'OK' end
  if cmd == 'TTL' then return ttl[key] or (data[key] and -1 or -2) end
  if cmd == 'PERSIST' then ttl[key]=nil;return 1 end
  if cmd == 'EXPIRE' then if data[key] then ttl[key]=tonumber(value);return 1 end return 0 end
  error(cmd)
end}
KEYS={'manifest','legacy'}
local function publish(expected)
  ARGV={expected,'next','604800'}
  return (function()
''' + script + '''
end)()
end
assert(publish('stale')==0)
assert(data.manifest=='old' and ttl.obsolete==nil and ttl.legacy==nil)
assert(publish('old')==1)
assert(data.manifest=='next' and ttl.obsolete==60 and ttl.legacy==nil)
assert(ttl.shared==42 and ttl.fresh==604800 and ttl.manifest==nil)
ttl.legacy=100
assert(publish('next')==1 and ttl.legacy==nil and ttl.shared==42)
'''
        lua = ctypes.CDLL(library)
        lua.luaL_newstate.restype = ctypes.c_void_p
        lua.luaL_openlibs.argtypes = [ctypes.c_void_p]
        lua.luaL_loadstring.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        lua.lua_pcallk.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_longlong, ctypes.c_void_p]
        lua.lua_tolstring.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
        lua.lua_tolstring.restype = ctypes.c_char_p
        lua.lua_close.argtypes = [ctypes.c_void_p]
        state = lua.luaL_newstate()
        try:
            lua.luaL_openlibs(state)
            status = lua.luaL_loadstring(state, program.encode())
            if status == 0:
                status = lua.lua_pcallk(state, 0, 0, 0, 0, None)
            self.assertEqual(status, 0, lua.lua_tolstring(state, -1, None))
        finally:
            lua.lua_close(state)

if __name__ == '__main__':
    unittest.main()

