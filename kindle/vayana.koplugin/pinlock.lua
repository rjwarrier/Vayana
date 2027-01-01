-- Vayana's own PIN on this Kindle: the saved record and the rules for checking it. It keeps other people
-- out of Vayana's pages; it does not encrypt books, which stay readable over USB. Only a salted, repeated
-- hash of the PIN is saved, in its own file: deleting that file from a computer is the way back in.
local P = { MIN = 4, MAX = 8, TRIES = 5, ROUNDS = 1000, FIRST_WAIT = 30, LONGEST_WAIT = 900, LONG_SLEEP = 900 }
P.ASK = { "sleep", "long", "start" }

function P.valid(pin)
    return type(pin) == "string" and pin:find("^%d+$") ~= nil and #pin >= P.MIN and #pin <= P.MAX
end

local function digest(pin, salt, rounds, sha256)
    local hash = sha256(salt .. ":" .. pin)
    for _ = 2, rounds do hash = sha256(hash .. salt) end
    return hash
end

function P.create(pin, crypto, ask)
    assert(P.valid(pin), "Use 4 to 8 digits")
    local salt = crypto.randomId()
    return { version = 1, salt = salt, rounds = P.ROUNDS, hash = digest(pin, salt, P.ROUNDS, crypto.sha256),
        ask = ask or "sleep", failed = 0 }
end

function P.validRecord(record)
    return type(record) == "table" and record.version == 1 and type(record.salt) == "string" and type(record.hash) == "string"
        and #record.hash == 64 and type(record.rounds) == "number" and record.rounds >= 1 and record.rounds <= 100000
end

-- Seconds left before another try. A clock set back never waits longer than the longest wait.
function P.wait(record, now)
    local left = (tonumber(record.wait_until) or 0) - now
    return left > 0 and math.min(left, P.LONGEST_WAIT) or 0
end

local function waitText(seconds)
    if seconds < 60 then return "Try again in " .. seconds .. " seconds." end
    local minutes = math.ceil(seconds / 60)
    return "Try again in " .. minutes .. (minutes == 1 and " minute." or " minutes.")
end

-- True, or false and what to tell the reader. Wrong tries are counted in the record: save it afterwards.
function P.check(record, pin, crypto, now)
    local left = P.wait(record, now)
    if left > 0 then return false, "Too many wrong tries. " .. waitText(left) end
    if not P.valid(pin) then return false, "Enter 4 to 8 digits." end
    if digest(pin, record.salt, record.rounds, crypto.sha256) == record.hash then
        record.failed, record.wait_until = 0, nil
        return true
    end
    record.failed = (tonumber(record.failed) or 0) + 1
    local over = record.failed - P.TRIES
    if over < 0 then return false, "Wrong PIN. Try again." end
    local wait = math.min(P.LONGEST_WAIT, P.FIRST_WAIT * 2 ^ math.min(over, 10))
    record.wait_until = now + wait
    return false, "Wrong PIN. " .. waitText(math.floor(wait))
end

-- Whether waking after this many seconds asleep asks for the PIN again.
function P.asksAfter(record, asleep)
    if record.ask == "start" then return false end
    if record.ask == "long" then return asleep < 0 or asleep >= P.LONG_SLEEP end
    return true
end

return P
