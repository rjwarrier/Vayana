-- Bounded, single-entry ZIP reader matching Vayana's ZipOutputStream format.
local ffi = require("ffi")
require("ffi/zlib_h")
if not pcall(ffi.typeof, "z_stream") then
    ffi.cdef[[
    typedef struct z_stream_s {
        unsigned char *next_in; unsigned int avail_in; unsigned long total_in;
        unsigned char *next_out; unsigned int avail_out; unsigned long total_out;
        char *msg; void *state;
        void *(*zalloc)(void *, unsigned int, unsigned int);
        void (*zfree)(void *, void *); void *opaque;
        int data_type; unsigned long adler; unsigned long reserved;
    } z_stream;
    ]]
end
ffi.cdef[[
const char *zlibVersion(void);
int inflateInit2_(z_stream *, int, const char *, int);
int inflate(z_stream *, int);
int inflateEnd(z_stream *);
]]
local z = ffi.loadlib("z", "1")
local Z = {}
local function number(data, at, width)
    assert(at >= 1 and at + width - 1 <= #data, "Truncated ZIP header")
    local value = 0
    for i = width - 1, 0, -1 do value = value * 256 + data:byte(at + i) end
    return value
end

function Z.unpack(data, maximum)
    assert(type(data) == "string" and #data >= 22, "Invalid snapshot ZIP")
    local ending
    for i = #data - 21, math.max(1, #data - 65557), -1 do
        if data:sub(i, i + 3) == "PK\005\006" and i + 21 + number(data, i + 20, 2) == #data then
            ending = i; break
        end
    end
    assert(ending and number(data, ending + 4, 2) == 0 and number(data, ending + 6, 2) == 0
        and number(data, ending + 8, 2) == 1 and number(data, ending + 10, 2) == 1,
        "Snapshot ZIP must have exactly one entry")
    local directory = number(data, ending + 16, 4) + 1
    assert(data:sub(directory, directory + 3) == "PK\001\002", "Invalid ZIP directory")
    local flags, method = number(data, directory + 8, 2), number(data, directory + 10, 2)
    local crc = number(data, directory + 16, 4)
    local compressed, expanded = number(data, directory + 20, 4), number(data, directory + 24, 4)
    local name_size, extra_size, comment_size = number(data, directory + 28, 2),
        number(data, directory + 30, 2), number(data, directory + 32, 2)
    assert(flags % 2 == 0 and (method == 0 or method == 8), "Unsupported ZIP compression")
    assert(expanded <= maximum and compressed <= #data, "Snapshot expands beyond the size limit")
    local name = data:sub(directory + 46, directory + 45 + name_size)
    assert(name == "annotations.json", "Unexpected snapshot ZIP entry")
    assert(directory + 46 + name_size + extra_size + comment_size == ending
        and number(data, ending + 12, 4) == ending - directory, "Invalid ZIP directory size")
    local header = number(data, directory + 42, 4) + 1
    assert(data:sub(header, header + 3) == "PK\003\004", "Invalid ZIP local header")
    assert(number(data, header + 8, 2) == method, "Inconsistent ZIP compression")
    local local_name_size, local_extra = number(data, header + 26, 2), number(data, header + 28, 2)
    assert(data:sub(header + 30, header + 29 + local_name_size) == name, "Inconsistent ZIP entry name")
    local first = header + 30 + local_name_size + local_extra
    assert(first + compressed <= directory, "Truncated snapshot ZIP")
    local input = data:sub(first, first + compressed - 1)
    local output
    if method == 0 then
        assert(#input == expanded, "Invalid stored ZIP size")
        output = input
    else
        local stream = ffi.new("z_stream[1]")
        local buffer = ffi.new("unsigned char[?]", expanded + 1)
        stream[0].next_in = ffi.cast("unsigned char *", input)
        stream[0].avail_in = #input
        stream[0].next_out, stream[0].avail_out = buffer, expanded + 1
        assert(z.inflateInit2_(stream, -15, z.zlibVersion(), ffi.sizeof("z_stream")) == 0,
            "Could not initialize ZIP decompression")
        local status = z.inflate(stream, 4)
        local size, remaining = tonumber(stream[0].total_out), tonumber(stream[0].avail_in)
        z.inflateEnd(stream)
        assert(status == 1 and size == expanded and remaining == 0, "Invalid compressed snapshot data")
        output = ffi.string(buffer, size)
    end
    assert(tonumber(z.crc32(z.crc32(0, nil, 0), output, #output)) == crc, "Snapshot ZIP checksum failed")
    return output
end

return Z
