-- Runtime helpers loaded into Hyprland (Lua config, 0.55+) by Link our PAIN.
-- Nothing is written to the user's config. A watchdog restores everything if
-- the app stops sending heartbeats.
if link_our_pain and link_our_pain.shutdown then pcall(link_our_pain.shutdown) end

local P = { saved = {}, sx = 1, sy = 1, lag = false, queue = {}, beat = os.time(), dirty = false }
link_our_pain = P

local function emit(msg) hl.dispatch(hl.dsp.event("linkourpain " .. msg)) end

local function set_global(key, value)
  local group, name = key:match("^([^.]+)%.(.+)$")
  local sub, leaf = name:match("^([^.]+)%.(.+)$")
  if sub then hl.config({ [group] = { [sub] = { [leaf] = value } } })
  else hl.config({ [group] = { [name] = value } }) end
end

function P.set(key, value)
  if P.saved[key] == nil then
    local old = hl.get_config(key)
    if old == nil then error("unknown option " .. key) end
    if old == "[[EMPTY]]" then old = "" end
    P.saved[key] = old
  end
  P.dirty = true
  set_global(key, value)
end

function P.unset(key)
  local old = P.saved[key]
  if old == nil then return end
  P.saved[key] = nil
  set_global(key, old)
end

function P.warp(x, y)
  hl.dispatch(hl.dsp.cursor.move({ x = x, y = y }))
  local p = hl.get_cursor_pos()
  if p then P.lx, P.ly = p.x, p.y end
end

function P.nudge(dx, dy)
  local p = hl.get_cursor_pos()
  if p then P.warp(p.x + dx, p.y + dy) end
end

local function step()
  local p = hl.get_cursor_pos()
  if not p then return end
  if not P.lx then P.lx, P.ly = p.x, p.y return end
  local dx, dy = p.x - P.lx, p.y - P.ly
  if P.lag then
    P.queue[#P.queue + 1] = { dx * P.sx, dy * P.sy }
    if #P.queue > 22 then
      local q = table.remove(P.queue, 1)
      P.warp(P.lx + q[1], P.ly + q[2])
    elseif dx ~= 0 or dy ~= 0 then
      P.warp(P.lx, P.ly)
    end
  elseif dx ~= 0 or dy ~= 0 then
    P.warp(P.lx + dx * P.sx, P.ly + dy * P.sy)
  end
end

P.timer = hl.timer(function() pcall(step) end, { timeout = 8, type = "repeat" })
P.timer:set_enabled(false)

function P.transform(sx, sy, lag)
  local p = hl.get_cursor_pos()
  P.sx, P.sy, P.lag, P.queue = sx, sy, lag, {}
  P.lx, P.ly = p and p.x, p and p.y
  local on = sx ~= 1 or sy ~= 1 or lag
  if on then P.dirty = true end
  P.timer:set_enabled(on)
end

function P.key(name)
  hl.dispatch(hl.dsp.send_key_state({ mods = "", key = name, state = "down" }))
  hl.timer(function()
    hl.dispatch(hl.dsp.send_key_state({ mods = "", key = name, state = "up" }))
  end, { timeout = 40, type = "oneshot" })
end

-- Content-free pulse: the app only learns that some key went down.
function P.keys(on)
  if P.sub then pcall(function() P.sub:remove() end) P.sub = nil end
  if not on then return end
  P.dirty = true
  P.sub = hl.on("input.keyboard.key", function(_, _, state)
    if state == 1 then emit("key") end
  end)
end

function P.rotate(name, mode, pos, scale, transform, original)
  P.rot = P.rot or {}
  if not P.rot[name] then P.rot[name] = { name = name, mode = mode, pos = pos, scale = scale, t = original } end
  P.dirty = true
  hl.monitor({ output = name, mode = mode, position = pos, scale = scale, transform = transform })
end

function P.unrotate()
  for _, r in pairs(P.rot or {}) do
    hl.monitor({ output = r.name, mode = r.mode, position = r.pos, scale = r.scale, transform = r.t })
  end
  P.rot = {}
end

function P.restore()
  P.dirty = false
  pcall(P.transform, 1, 1, false)
  pcall(P.keys, false)
  pcall(P.unrotate)
  for key, old in pairs(P.saved) do pcall(set_global, key, old) end
  P.saved = {}
end

function P.heartbeat() P.beat = os.time() end

P.watchdog = hl.timer(function()
  if os.time() - P.beat > 12 then
    if P.dirty then P.restore() end
    P.shutdown()
  end
end, { timeout = 3000, type = "repeat" })

-- Binds are created once per config load and toggled, because unbinding can
-- drop other binds on the same key.
if not link_our_pain_f8 then
  link_our_pain_f8 = hl.bind("F8", function()
    local cur = link_our_pain
    if cur then cur.restore() end
    emit("reset")
  end, { ignore_mods = true, dont_inhibit = true, non_consuming = true, description = "Link our PAIN: reset malus" })
end
link_our_pain_f8:set_enabled(false)

function P.arm(on) link_our_pain_f8:set_enabled(on) end

function P.overlay_rule(w, h, monitor)
  if link_our_pain_rule then pcall(function() link_our_pain_rule:set_enabled(false) end) end
  local rule = {
    name = "link-our-pain-overlay",
    match = { initial_title = "^PAIN Overlay$" },
    float = true, pin = true, no_initial_focus = true, no_anim = true,
    no_blur = true, no_shadow = true, no_dim = true, border_size = 0, rounding = 0,
    opacity = "1.0 override 1.0 override",
    size = { tostring(w), tostring(h) }, move = { "0", "0" },
  }
  if monitor then rule.monitor = monitor end
  link_our_pain_rule = hl.window_rule(rule)
end

function P.shutdown()
  P.restore()
  P.timer:set_enabled(false)
  P.watchdog:set_enabled(false)
  pcall(P.arm, false)
  if link_our_pain_rule then pcall(function() link_our_pain_rule:set_enabled(false) end) end
  if link_our_pain == P then link_our_pain = nil end
end
