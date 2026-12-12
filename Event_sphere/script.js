/* =====================================================================
 * EVENTSPHERE — CLIENT-SIDE EVENT & REGISTRATION DEMO
 *
 * HONEST CAPABILITY NOTES:
 * - Data lives in this browser's LocalStorage. "Real-time" seat updates
 *   work instantly inside the app and across tabs of the SAME browser
 *   (via the 'storage' event). There is NO multi-user/server sync.
 * - Login is DEMO-ONLY (client-side, weak hash). Real apps need a
 *   server: hashed passwords (bcrypt/argon2), sessions/JWT, and
 *   server-side role checks.
 * - The QR code is a real, scannable QR (custom encoder, byte mode,
 *   EC level L, versions 1–4, mask 0) that encodes the ticket code.
 *   Camera-based check-in is not included; admins can verify a ticket
 *   code manually.
 *
 * Demo logins:
 * - Admin:       admin@eventsphere.demo / Admin@123
 * - Participant: demo@eventsphere.demo  / Demo@123
 * ===================================================================== */

(() => {
  'use strict';

  /* ========== 1. UTILITIES (safe DOM builder: never uses innerHTML) ========== */
  const $ = (selector, root = document) => root.querySelector(selector);

  /** Builds an element; text is always inserted as text nodes. */
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [key, val] of Object.entries(props || {})) {
      if (val == null || val === false) continue;
      if (key === 'class') el.className = val;
      else if (key === 'text') el.textContent = val;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), val);
      else el.setAttribute(key, val === true ? '' : val);
    }
    kids
      .flat(2)
      .filter((c) => c != null && c !== false)
      .forEach((c) => el.append(c.nodeType ? c : document.createTextNode(String(c))));
    return el;
  };

  const uid = (prefix) =>
    prefix +
    Math.random().toString(36).slice(2, 8).toUpperCase() +
    Date.now().toString(36).slice(-3).toUpperCase();

  const hash = (str) => {
    let x = 5381;
    for (const ch of str) {
      x = ((x << 5) + x + ch.charCodeAt(0)) >>> 0;
    }
    return x.toString(16);
  };

  const today = () => new Date().toISOString().slice(0, 10);

  const fmtDate = (d) =>
    new Date(`${d}T00:00`).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  const isPast = (ev) => ev.date < today();

  const toast = (msg, type = 'ok') => {
    const el = h('div', { class: `toast ${type}`, role: 'status', text: msg });
    document.body.append(el);
    setTimeout(() => el.remove(), 3500);
  };

  const CATS = {
    Hackathon: '💻',
    Workshop: '🧠',
    Bootcamp: '🌐',
    Seminar: '🔐',
    Summit: '🚀',
    Cultural: '🎭',
  };

  const imgFor = (title, cat) => ({
    emoji: CATS[cat] || '🎫',
    hue: parseInt(hash(title), 16) % 360,
  });

  /* ========== 2. QR CODE GENERATOR (byte mode, EC level L, v1-4, mask 0) ========== */
  const QR = (() => {
    const mul = (x, y) => {
      let z = 0;
      for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11d);
        z ^= ((y >>> i) & 1) * x;
      }
      return z;
    };

    const rs = (data, n) => {
      const g = Array(n).fill(0);
      g[n - 1] = 1;
      let r = 1;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          g[j] = mul(g[j], r);
          if (j + 1 < n) g[j] ^= g[j + 1];
        }
        r = mul(r, 2);
      }
      const out = Array(n).fill(0);
      for (const b of data) {
        const f = b ^ out.shift();
        out.push(0);
        g.forEach((c, j) => {
          out[j] ^= mul(c, f);
        });
      }
      return out;
    };

    // [max bytes, data codewords, ec codewords]
    const CAP = [
      [17, 19, 7],
      [32, 34, 10],
      [53, 55, 15],
      [78, 80, 20],
    ];

    return (text) => {
      const bytes = [...new TextEncoder().encode(text)];
      const vi = CAP.findIndex((c) => bytes.length <= c[0]);
      if (vi < 0) throw new Error('Text too long for QR');

      const [, dcw, ecw] = CAP[vi];
      const size = 21 + 4 * vi;
      const bits = [];

      const put = (val, count) => {
        for (let i = count - 1; i >= 0; i--) bits.push((val >>> i) & 1);
      };

      put(4, 4); // Byte mode indicator
      put(bytes.length, 8);
      bytes.forEach((b) => put(b, 8));
      put(0, Math.min(4, dcw * 8 - bits.length));
      while (bits.length % 8) bits.push(0);
      for (let p = 0xec; bits.length < dcw * 8; p ^= 0xec ^ 0x11) {
        put(p, 8);
      }

      const cw = [];
      for (let i = 0; i < bits.length; i += 8) {
        cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
      }

      const all = cw.concat(rs(cw, ecw));
      const m = Array.from({ length: size }, () => Array(size).fill(false));
      const fn = Array.from({ length: size }, () => Array(size).fill(false));

      const set = (x, y, d) => {
        m[y][x] = d;
        fn[y][x] = true;
      };

      for (let i = 0; i < size; i++) {
        set(6, i, i % 2 === 0);
        set(i, 6, i % 2 === 0);
      }

      const finder = (cx, cy) => {
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) {
            const x = cx + dx;
            const y = cy + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const d = Math.max(Math.abs(dx), Math.abs(dy));
            set(x, y, d !== 2 && d !== 4);
          }
        }
      };

      finder(3, 3);
      finder(size - 4, 3);
      finder(3, size - 4);

      if (vi > 0) {
        const c = size - 7;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            set(c + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      }

      // Format bits: EC level L (01) + mask 0 (000)
      const fd = 8;
      let rem = fd;
      for (let i = 0; i < 10; i++) {
        rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      }
      const fb = ((fd << 10) | rem) ^ 0x5412;
      const g = (i) => ((fb >>> i) & 1) !== 0;

      for (let i = 0; i <= 5; i++) set(8, i, g(i));
      set(8, 7, g(6));
      set(8, 8, g(7));
      set(7, 8, g(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, g(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, g(i));
      set(8, size - 8, true);

      let k = 0;
      for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let v = 0; v < size; v++) {
          for (let j = 0; j < 2; j++) {
            const x = right - j;
            const y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
            if (!fn[y][x] && k < all.length * 8) {
              m[y][x] = ((all[k >>> 3] >>> (7 - (k & 7))) & 1) !== 0;
              k++;
            }
          }
        }
      }

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (!fn[y][x] && (x + y) % 2 === 0) m[y][x] = !m[y][x];
        }
      }

      return m;
    };
  })();

  /** Draws the QR matrix on a canvas element. */
  const qrCanvas = (text, scale = 6) => {
    const m = QR(text);
    const q = 4;
    const n = m.length;
    const px = (n + 2 * q) * scale;
    const c = h('canvas', { width: px, height: px, role: 'img', 'aria-label': 'Ticket QR code' });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#000';
    m.forEach((row, y) => {
      row.forEach((d, xx) => {
        if (d) ctx.fillRect((xx + q) * scale, (y + q) * scale, scale, scale);
      });
    });
    return c;
  };

  /* ========== 3. DATA MANAGEMENT (LocalStorage) ========== */
  const KEY = 'eventsphere_db_v1';
  const SKEY = 'eventsphere_session_v1';

  const DB = {
    d: null,
    load() {
      try {
        this.d = JSON.parse(localStorage.getItem(KEY));
      } catch {
        this.d = null;
      }
      if (!this.d || !Array.isArray(this.d.events)) this.seed();
    },
    save() {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.d));
      } catch (e) {
        toast(`Could not save data: ${e.message}`, 'error');
      }
    },
    recount() {
      this.d.events.forEach((e) => {
        e.registered = this.d.regs.filter((r) => r.eventId === e.id).length;
      });
    },
    seed() {
      const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
      const mk = (title, category, n, time, venue, maxSeats, description) => ({
        id: uid('E'),
        title,
        description,
        category,
        date: day(n),
        time,
        venue,
        maxSeats,
        registered: 0,
        image: imgFor(title, category),
        status: 'published',
      });

      const events = [
        mk('National Coding Hackathon', 'Hackathon', 12, '09:00', 'Main Auditorium', 150, '24-hour team hackathon to build solutions for real campus problems. Mentors, snacks and prizes included.'),
        mk('AI and Machine Learning Workshop', 'Workshop', 18, '10:30', 'Computer Lab 3', 60, 'Hands-on introduction to machine learning: data preparation, training a model and evaluating results.'),
        mk('Web Development Bootcamp', 'Bootcamp', 25, '09:30', 'Seminar Hall B', 100, 'Two-day bootcamp covering HTML, CSS, JavaScript and building a complete responsive website.'),
        mk('Cybersecurity Seminar', 'Seminar', 32, '14:00', 'Conference Room 1', 80, 'Industry experts discuss modern threats, safe coding practices and careers in security.'),
        mk('Entrepreneurship and Startup Summit', 'Summit', 40, '11:00', 'Innovation Centre', 200, 'Meet founders and investors, pitch ideas and learn how to turn a project into a startup.'),
      ];

      const now = Date.now();
      const users = [
        { id: 'U-ADMIN', name: 'Event Organiser', email: 'admin@eventsphere.demo', phone: '', pass: hash('Admin@123'), role: 'admin', created: now },
        { id: 'U-DEMO', name: 'Demo Student', email: 'demo@eventsphere.demo', phone: '9876543210', pass: hash('Demo@123'), role: 'participant', created: now },
      ];

      const regs = events.slice(0, 2).map((e) => ({
        id: uid('R'),
        ticket: `ES-${uid('').slice(0, 8)}`,
        userId: 'U-DEMO',
        eventId: e.id,
        at: now,
      }));

      this.d = {
        events,
        users,
        regs,
        notes: [{ id: uid('N'), userId: 'U-DEMO', text: 'Welcome to EventSphere! Browse events and register.', time: now, read: false }],
      };
      this.recount();
      this.save();
    },
  };

  const notify = (userId, text) => {
    DB.d.notes.unshift({ id: uid('N'), userId, text, time: Date.now(), read: false });
    DB.d.notes.length = Math.min(DB.d.notes.length, 200);
  };

  const evById = (id) => DB.d.events.find((e) => e.id === id);
  const userById = (id) => DB.d.users.find((u) => u.id === id);

  /* ========== 4. FORM VALIDATION ========== */
  const V = {
    req: (label) => (v) => v.trim() !== '' || `${label} is required.`,
    min: (label, n) => (v) => v.trim().length >= n || `${label} must be at least ${n} characters.`,
    email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) || 'Enter a valid email address.',
    phone: (v) => !v.trim() || /^[0-9+\-\s]{7,15}$/.test(v.trim()) || 'Enter a valid phone number.',
    password: (v) =>
      (v.length >= 6 && /[A-Za-z]/.test(v) && /\d/.test(v)) ||
      'Password needs 6+ characters with a letter and a number.',
  };

  /* ========== 5. AUTHENTICATION (DEMO ONLY) ========== */
  const Auth = {
    current() {
      const id = localStorage.getItem(SKEY);
      return DB.d.users.find((u) => u.id === id) || null;
    },
    signup({ name, email, phone, password }) {
      email = email.trim().toLowerCase();
      if (DB.d.users.some((u) => u.email === email)) {
        throw new Error('An account with this email already exists.');
      }
      const u = {
        id: uid('U'),
        name: name.trim(),
        email,
        phone: phone.trim(),
        pass: hash(password),
        role: 'participant',
        created: Date.now(),
      };
      DB.d.users.push(u);
      notify('admin', `New participant signed up: ${u.name}`);
      DB.save();
      localStorage.setItem(SKEY, u.id);
      return u;
    },
    login(email, password) {
      const u = DB.d.users.find(
        (x) => x.email === email.trim().toLowerCase() && x.pass === hash(password)
      );
      if (!u) throw new Error('Invalid email or password.');
      localStorage.setItem(SKEY, u.id);
      return u;
    },
    logout() {
      localStorage.removeItem(SKEY);
    },
    needAdmin() {
      const u = this.current();
      if (!u || u.role !== 'admin') throw new Error('Admin access required.');
    },
  };

  /* ========== 6. EVENT + REGISTRATION MANAGEMENT ========== */
  const Ev = {
    save(v, id) {
      Auth.needAdmin();
      const max = parseInt(v.maxSeats, 10);
      const old = id && evById(id);
      if (old && max < old.registered) {
        throw new Error(`Capacity cannot be below current registrations (${old.registered}).`);
      }
      const data = {
        title: v.title.trim(),
        description: v.description.trim(),
        category: v.category,
        date: v.date,
        time: v.time,
        venue: v.venue.trim(),
        maxSeats: max,
        status: v.status,
        image: imgFor(v.title, v.category),
      };
      if (old) {
        Object.assign(old, data);
        DB.d.regs
          .filter((r) => r.eventId === id)
          .forEach((r) =>
            notify(r.userId, `Event updated: "${old.title}". Please re-check date, time and venue.`)
          );
      } else {
        DB.d.events.push({ id: uid('E'), registered: 0, ...data });
      }
      DB.save();
    },
    toggle(id) {
      Auth.needAdmin();
      const e = evById(id);
      e.status = e.status === 'published' ? 'draft' : 'published';
      DB.save();
      return e.status;
    },
    remove(id) {
      Auth.needAdmin();
      const e = evById(id);
      DB.d.regs
        .filter((r) => r.eventId === id)
        .forEach((r) =>
          notify(r.userId, `Event cancelled: "${e.title}" was removed by the organiser.`)
        );
      DB.d.regs = DB.d.regs.filter((r) => r.eventId !== id);
      DB.d.events = DB.d.events.filter((x) => x.id !== id);
      DB.recount();
      DB.save();
    },
  };

  const Reg = {
    has: (u, e) => DB.d.regs.some((r) => r.userId === u && r.eventId === e),
    add(userId, eventId) {
      const ev = evById(eventId);
      if (!ev || ev.status !== 'published') throw new Error('This event is not available.');
      if (isPast(ev)) throw new Error('This event has already taken place.');
      if (this.has(userId, eventId)) throw new Error('You are already registered for this event.');
      if (DB.d.regs.filter((r) => r.eventId === eventId).length >= ev.maxSeats) {
        throw new Error('Sorry, this event is full.');
      }
      const reg = {
        id: uid('R'),
        ticket: `ES-${uid('').slice(0, 8)}`,
        userId,
        eventId,
        at: Date.now(),
      };
      DB.d.regs.push(reg);
      DB.recount();
      notify(userId, `Registration confirmed for "${ev.title}". Ticket: ${reg.ticket}`);
      notify('admin', `${userById(userId).name} registered for "${ev.title}" (${ev.registered}/${ev.maxSeats}).`);
      DB.save();
      return reg;
    },
    cancel(regId, byAdmin) {
      if (byAdmin) Auth.needAdmin();
      const idx = DB.d.regs.findIndex((r) => r.id === regId);
      if (idx < 0) throw new Error('Registration not found.');
      const [r] = DB.d.regs.splice(idx, 1);
      const ev = evById(r.eventId);
      DB.recount();
      notify(r.userId, `Your registration for "${ev.title}" was ${byAdmin ? 'removed by the organiser' : 'cancelled'}.`);
      if (!byAdmin) notify('admin', `${userById(r.userId).name} cancelled "${ev.title}".`);
      DB.save();
    },
  };

  /* ========== 7. STYLES (injected by JS) ========== */
  const CSS = `
    :root{--navy:#0f172a;--navy2:#1e1b4b;--p:#7c3aed;--p2:#a78bfa;--bg:#f4f5fb;--mut:#64748b;--ok:#059669;--err:#dc2626;--bd:#e2e8f0}
    *{box-sizing:border-box}
    body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--navy);line-height:1.5}
    button,input,select,textarea{font:inherit}
    h1,h2,h3{margin:.2rem 0 .5rem}
    .mut{color:var(--mut)}
    :focus-visible{outline:3px solid var(--p2);outline-offset:2px}
    .btn{border:0;border-radius:10px;padding:.6rem 1.1rem;font-weight:600;cursor:pointer;background:linear-gradient(135deg,var(--p),#5b21b6);color:#fff;transition:.2s}
    .btn:hover{transform:translateY(-1px);box-shadow:0 6px 16px #7c3aed55}
    .btn:disabled{opacity:.5;cursor:not-allowed;transform:none;box-shadow:none}
    .btn.sec{background:#fff;color:var(--navy);border:1px solid var(--bd)}
    .btn.danger{background:var(--err)}
    .btn.sm{padding:.3rem .7rem;font-size:.85rem}
    .top{background:linear-gradient(120deg,var(--navy),var(--navy2));color:#fff;display:flex;align-items:center;gap:.8rem;padding:.6rem 1.2rem;flex-wrap:wrap;position:sticky;top:0;z-index:20;min-height:56px}
    .brand{font-weight:800;font-size:1.3rem}
    .brand b{color:var(--p2)}
    .sp{flex:1}
    .nav{display:flex;gap:.3rem;overflow-x:auto;max-width:100%}
    .navb{background:transparent;border:0;color:#cbd5e1;padding:.5rem .8rem;border-radius:8px;cursor:pointer;white-space:nowrap;text-align:left;transition:.2s}
    .navb:hover{background:#ffffff1a}
    .navb.on{background:var(--p);color:#fff}
    .dot{background:var(--err);color:#fff;border-radius:99px;font-size:.7rem;padding:0 .4rem;margin-left:.3rem}
    .layout{display:grid;grid-template-columns:220px 1fr}
    .side{background:var(--navy);padding:1rem;position:sticky;top:56px;height:calc(100vh - 56px)}
    .side .nav{flex-direction:column}
    .content{padding:1.2rem;max-width:1200px;margin:0 auto;width:100%;animation:f .3s}
    @media(max-width:800px){.layout{grid-template-columns:1fr}.side{height:auto;position:static;padding:.4rem}.side .nav{flex-direction:row}}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:1rem}
    .grid .empty{grid-column:1/-1}
    .ev{background:#fff;border-radius:16px;overflow:hidden;border:1px solid var(--bd);transition:.2s;display:flex;flex-direction:column}
    .ev:hover{transform:translateY(-3px);box-shadow:0 10px 25px #0f172a1a}
    .ban{height:120px;display:grid;place-items:center;font-size:3rem;border-radius:12px}
    .ev .ban{border-radius:0}
    .evb{padding:1rem;display:flex;flex-direction:column;gap:.4rem;flex:1}
    .evb h3{margin:.2rem 0}
    .tags{display:flex;gap:.4rem;flex-wrap:wrap}
    .badge{display:inline-block;padding:.1rem .6rem;border-radius:99px;font-size:.75rem;font-weight:600;background:#ede9fe;color:#5b21b6}
    .badge.ok{background:#d1fae5;color:#065f46}
    .badge.warn{background:#fef3c7;color:#92400e}
    .badge.err{background:#fee2e2;color:#991b1b}
    .badge.gray{background:#e2e8f0;color:#334155}
    .meter{height:8px;background:#e2e8f0;border-radius:9px;overflow:hidden}
    .meter i{display:block;height:100%;background:linear-gradient(90deg,var(--p),var(--p2));transition:width .4s}
    .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1rem;margin-bottom:1rem}
    .stat{background:#fff;border:1px solid var(--bd);border-radius:14px;padding:1rem;border-top:4px solid var(--p)}
    .stat b{font-size:1.8rem;display:block}
    .stat span{color:var(--mut);font-size:.85rem}
    .panel{background:#fff;border:1px solid var(--bd);border-radius:14px;padding:1rem;margin-bottom:1rem}
    .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:1rem}
    .bar{margin:.6rem 0}
    .bar div:first-child{display:flex;justify-content:space-between;font-size:.88rem}
    .tw{overflow-x:auto}
    table{width:100%;border-collapse:collapse;font-size:.92rem}
    th,td{padding:.6rem;text-align:left;border-bottom:1px solid var(--bd);white-space:nowrap}
    th{color:var(--mut);font-size:.75rem;text-transform:uppercase}
    .tools{display:flex;gap:.6rem;flex-wrap:wrap;margin-bottom:1rem}
    .tools input,.tools select,.fld input,.fld select,.fld textarea{padding:.6rem .8rem;border:1px solid var(--bd);border-radius:10px;background:#fff;width:100%}
    .tools input{flex:1;min-width:180px}
    .tools select{width:auto}
    .fld{display:block;margin-bottom:.8rem;font-weight:600;font-size:.9rem}
    .fld input,.fld select,.fld textarea{margin-top:.25rem;font-weight:400}
    .fld small,.ferr{color:var(--err);display:block;font-weight:500}
    .ov{position:fixed;inset:0;background:#0f172a99;display:grid;place-items:center;z-index:50;padding:1rem;animation:f .2s}
    .md{background:#fff;border-radius:16px;padding:1.4rem;width:100%;max-width:540px;max-height:92vh;overflow:auto}
    .md.wide{max-width:820px}
    .md h2{margin-top:0}
    .row{display:flex;gap:.5rem;flex-wrap:wrap;justify-content:flex-end;margin-top:1rem}
    .toast{position:fixed;bottom:1rem;right:1rem;background:var(--navy);color:#fff;padding:.8rem 1.1rem;border-radius:10px;z-index:99;max-width:90vw;animation:f .2s;border-left:5px solid var(--ok)}
    .toast.error{border-color:var(--err)}
    .empty{text-align:center;color:var(--mut);padding:2.5rem 1rem;background:#fff;border:2px dashed var(--bd);border-radius:14px}
    .spin{width:38px;height:38px;border:4px solid #ddd;border-top-color:var(--p);border-radius:50%;animation:s .8s linear infinite;margin:20vh auto}
    .hero{background:linear-gradient(135deg,var(--navy),#3b1d8f);color:#fff;padding:4rem 1.2rem;text-align:center}
    .hero h1{font-size:clamp(2rem,6vw,3.4rem)}
    .hero p{max-width:620px;margin:0 auto 1.2rem;color:#ddd6fe}
    .note{background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:10px;padding:.7rem;font-size:.85rem;margin:.6rem 0}
    .tk{text-align:center}
    .tk canvas{max-width:100%;border:1px solid var(--bd);border-radius:10px}
    .nt{padding:.8rem;border-bottom:1px solid var(--bd);display:flex;justify-content:space-between;gap:1rem}
    .nt.new{background:#f5f3ff;font-weight:600}
    @keyframes f{from{opacity:0}}
    @keyframes s{to{transform:rotate(360deg)}}
  `;

  /* ========== 8. UI COMPONENTS ========== */
  function modal(title, body, wide = false) {
    const prev = document.activeElement;
    const close = () => {
      ov.remove();
      document.removeEventListener('keydown', esc);
      if (prev && prev.focus) prev.focus();
    };
    const esc = (e) => {
      if (e.key === 'Escape') close();
    };
    const ov = h(
      'div',
      {
        class: 'ov',
        onclick: (e) => {
          if (e.target === ov) close();
        },
      },
      h(
        'div',
        {
          class: `md${wide ? ' wide' : ''}`,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': title,
        },
        h('h2', { text: title }),
        body
      )
    );
    document.addEventListener('keydown', esc);
    document.body.append(ov);
    const first = ov.querySelector('input,select,textarea,button');
    if (first) first.focus();
    return close;
  }

  function confirmBox(msg, onYes, label = 'Confirm') {
    let close;
    close = modal(
      'Please confirm',
      h(
        'div',
        {},
        h('p', { text: msg }),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn sec', onclick: () => close(), text: 'Cancel' }),
          h('button', {
            class: 'btn danger',
            onclick: () => {
              close();
              onYes();
            },
            text: label,
          })
        )
      )
    );
  }

  function Form(fields, submitLabel, onSubmit, onCancel) {
    const err = h('div', { class: 'ferr', role: 'alert' });
    const refs = {};
    const nodes = fields.map((f) => {
      const small = h('small');
      let inp;
      if (f.type === 'select') {
        inp = h(
          'select',
          { name: f.name },
          f.options.map((o) => h('option', { value: o, selected: o === f.value, text: o }))
        );
      } else if (f.type === 'textarea') {
        inp = h('textarea', { name: f.name, rows: 4, text: f.value || '' });
      } else {
        inp = h('input', {
          name: f.name,
          type: f.type || 'text',
          value: f.value == null ? '' : f.value,
          min: f.min,
          max: f.max,
          autocomplete: f.ac,
        });
      }
      refs[f.name] = [inp, small, f];
      return h('label', { class: 'fld' }, f.label, inp, small);
    });

    const form = h(
      'form',
      { novalidate: 'true' },
      nodes,
      err,
      h(
        'div',
        { class: 'row' },
        onCancel && h('button', { type: 'button', class: 'btn sec', onclick: onCancel, text: 'Cancel' }),
        h('button', { class: 'btn', type: 'submit', text: submitLabel })
      )
    );

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      let ok = true;
      const vals = {};
      for (const [k, [inp, small, f]] of Object.entries(refs)) {
        vals[k] = inp.value;
        let msg = '';
        for (const rule of f.rules || []) {
          const res = rule(inp.value, vals);
          if (res !== true) {
            msg = res;
            break;
          }
        }
        small.textContent = msg;
        inp.setAttribute('aria-invalid', String(Boolean(msg)));
        if (msg) ok = false;
      }
      if (!ok) return;
      err.textContent = '';
      try {
        onSubmit(vals);
      } catch (ex) {
        err.textContent = ex.message;
      }
    });

    return form;
  }

  const banner = (ev) =>
    h('div', {
      class: 'ban',
      'aria-hidden': 'true',
      style: `background:linear-gradient(135deg,hsl(${+ev.image.hue},65%,32%),hsl(${(+ev.image.hue + 50) % 360},70%,55%))`,
      text: ev.image.emoji,
    });

  const avail = (ev) => {
    const left = ev.maxSeats - ev.registered;
    if (isPast(ev)) return ['Completed', 'gray'];
    if (left <= 0) return ['Full', 'err'];
    if (left / ev.maxSeats <= 0.2) return [`Only ${left} left`, 'warn'];
    return [`${left} seats left`, 'ok'];
  };

  /* ========== 9. APP STATE + NAVIGATION ========== */
  const S = { view: '', q: '', cat: 'All', aq: '', aev: 'all' };
  const go = (v) => {
    S.view = v;
    render();
    window.scrollTo(0, 0);
  };

  /* ========== 10. SHARED VIEWS ========== */
  function EventCard(ev, u) {
    const [lbl, cls] = avail(ev);
    const pct = Math.round((ev.registered / ev.maxSeats) * 100);
    const reg = u && Reg.has(u.id, ev.id);

    return h(
      'article',
      { class: 'ev' },
      banner(ev),
      h(
        'div',
        { class: 'evb' },
        h(
          'div',
          { class: 'tags' },
          h('span', { class: 'badge', text: ev.category }),
          h('span', { class: `badge ${cls}`, text: lbl }),
          reg && h('span', { class: 'badge ok', text: '✓ Registered' })
        ),
        h('h3', { text: ev.title }),
        h('div', { class: 'mut', text: `📅 ${fmtDate(ev.date)} · ${ev.time}` }),
        h('div', { class: 'mut', text: `📍 ${ev.venue}` }),
        h('div', { class: 'meter', role: 'img', 'aria-label': `${pct}% of seats filled` }, h('i', { style: `width:${pct}%` })),
        h('small', { class: 'mut', text: `${ev.registered}/${ev.maxSeats} seats taken` }),
        h(
          'div',
          { class: 'row', style: 'justify-content:flex-start;margin-top:auto' },
          h('button', {
            class: 'btn sm',
            onclick: () => (u ? openDetails(ev, u) : openLogin()),
            text: u ? 'View details' : 'Login to register',
          })
        )
      )
    );
  }

  function openDetails(ev, u) {
    const [lbl, cls] = avail(ev);
    const reg = Reg.has(u.id, ev.id);
    const can = !reg && ev.status === 'published' && !isPast(ev) && ev.registered < ev.maxSeats;
    let close;

    const body = h(
      'div',
      {},
      banner(ev),
      h(
        'div',
        { class: 'tags', style: 'margin:.6rem 0' },
        h('span', { class: 'badge', text: ev.category }),
        h('span', { class: `badge ${cls}`, text: lbl }),
        ev.status !== 'published' && h('span', { class: 'badge gray', text: 'Draft' })
      ),
      h('p', { text: ev.description }),
      h('p', { text: `📅 ${fmtDate(ev.date)} at ${ev.time}` }),
      h('p', { text: `📍 ${ev.venue}` }),
      h('p', { text: `💺 ${ev.registered} of ${ev.maxSeats} seats taken` }),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn sec', onclick: () => close(), text: 'Close' }),
        u.role === 'participant' &&
          h('button', {
            class: 'btn',
            disabled: !can,
            text: reg ? 'Already registered' : can ? 'Register now' : lbl,
            onclick: () => {
              try {
                const r = Reg.add(u.id, ev.id);
                close();
                render();
                showTicket(r, true);
              } catch (e) {
                toast(e.message, 'error');
              }
            },
          })
      )
    );

    close = modal(ev.title, body);
  }

  function showTicket(reg, fresh) {
    const ev = evById(reg.eventId);
    const us = userById(reg.userId);
    let c;
    try {
      c = qrCanvas(reg.ticket);
    } catch (e) {
      c = h('p', { text: `QR unavailable: ${e.message}` });
    }

    const dl = h('button', {
      class: 'btn sec',
      text: 'Download QR',
      onclick: () => {
        if (c.toDataURL) {
          h('a', { href: c.toDataURL('image/png'), download: `${reg.ticket}.png` }).click();
        }
      },
    });

    const close = modal(
      fresh ? '🎉 Registration confirmed' : 'Your ticket',
      h(
        'div',
        { class: 'tk' },
        h('p', {
          text: fresh
            ? `You are registered for ${ev.title}. A confirmation was added to your notifications.`
            : ev.title,
        }),
        c,
        h('h3', { text: reg.ticket }),
        h('p', { class: 'mut', text: `${us.name} · ${fmtDate(ev.date)} ${ev.time} · ${ev.venue}` }),
        h('div', {
          class: 'note',
          text: 'The QR encodes this ticket code. Camera check-in is not built in; organisers can verify codes under Registrations.',
        }),
        h('div', { class: 'row' }, dl, h('button', { class: 'btn', onclick: () => close(), text: 'Done' }))
      )
    );
  }

  function NotesView(u) {
    const target = u.role === 'admin' ? 'admin' : u.id;
    const list = DB.d.notes.filter((n) => n.userId === target);

    return h(
      'div',
      {},
      h('h1', { text: 'Notification centre' }),
      h('p', { class: 'mut', text: 'In-app notifications stored in this browser (no email/SMS is sent).' }),
      h(
        'div',
        { class: 'tools' },
        h('button', {
          class: 'btn sec sm',
          text: 'Mark all as read',
          onclick: () => {
            list.forEach((n) => {
              n.read = true;
            });
            DB.save();
            render();
          },
        })
      ),
      list.length
        ? h(
            'div',
            { class: 'panel' },
            list.map((n) =>
              h(
                'div',
                { class: `nt${n.read ? '' : ' new'}` },
                h('span', { text: n.text }),
                h('small', { class: 'mut', text: new Date(n.time).toLocaleString() })
              )
            )
          )
        : h('div', { class: 'empty', text: '🔔 No notifications yet.' })
    );
  }

  /* ========== 11. PARTICIPANT DASHBOARD ========== */
  function EventsView(u) {
    const grid = h('div', { class: 'grid' });
    const q = h('input', {
      type: 'search',
      placeholder: 'Search events by name…',
      'aria-label': 'Search events',
      value: S.q,
    });
    const cat = h(
      'select',
      { 'aria-label': 'Filter by category' },
      ['All', ...Object.keys(CATS)].map((c) => h('option', { value: c, selected: c === S.cat, text: c }))
    );

    const draw = () => {
      S.q = q.value;
      S.cat = cat.value;
      const list = DB.d.events
        .filter(
          (e) =>
            e.status === 'published' &&
            e.title.toLowerCase().includes(q.value.trim().toLowerCase()) &&
            (cat.value === 'All' || e.category === cat.value)
        )
        .sort((a, b) => a.date.localeCompare(b.date));

      grid.replaceChildren(
        ...(list.length
          ? list.map((e) => EventCard(e, u))
          : [h('div', { class: 'empty', text: '🔍 No events match your search.' })])
      );
    };

    q.addEventListener('input', draw);
    cat.addEventListener('change', draw);
    draw();

    return h(
      'div',
      {},
      h('h1', { text: 'Discover events' }),
      h('p', { class: 'mut', text: 'Seat counts update instantly in this browser (and across its open tabs).' }),
      h('div', { class: 'tools' }, q, cat),
      grid
    );
  }

  function MineView(u) {
    const mine = DB.d.regs
      .filter((r) => r.userId === u.id)
      .map((r) => ({ r, ev: evById(r.eventId) }))
      .sort((a, b) => a.ev.date.localeCompare(b.ev.date));

    if (!mine.length) {
      return h(
        'div',
        {},
        h('h1', { text: 'My registrations' }),
        h(
          'div',
          { class: 'empty' },
          h('p', { text: '🎟️ You have not registered for any events yet.' }),
          h('button', { class: 'btn', onclick: () => go('events'), text: 'Browse events' })
        )
      );
    }

    return h(
      'div',
      {},
      h('h1', { text: 'My registrations' }),
      h(
        'div',
        { class: 'grid' },
        mine.map(({ r, ev }) => {
          const [lbl, cls] = avail(ev);
          return h(
            'article',
            { class: 'ev' },
            banner(ev),
            h(
              'div',
              { class: 'evb' },
              h(
                'div',
                { class: 'tags' },
                h('span', { class: `badge ${isPast(ev) ? 'gray' : 'ok'}`, text: isPast(ev) ? 'Completed' : 'Confirmed' }),
                h('span', { class: `badge ${cls}`, text: lbl })
              ),
              h('h3', { text: ev.title }),
              h('div', { class: 'mut', text: `📅 ${fmtDate(ev.date)} · ${ev.time}` }),
              h('div', { class: 'mut', text: `📍 ${ev.venue}` }),
              h('small', { text: `Ticket: ${r.ticket}` }),
              h(
                'div',
                { class: 'row', style: 'justify-content:flex-start;margin-top:auto' },
                h('button', { class: 'btn sm', onclick: () => showTicket(r, false), text: 'View ticket' }),
                h('button', {
                  class: 'btn sec sm',
                  onclick: () =>
                    confirmBox(
                      `Cancel your registration for "${ev.title}"?`,
                      () => {
                        try {
                          Reg.cancel(r.id, false);
                          toast('Registration cancelled.');
                          render();
                        } catch (e) {
                          toast(e.message, 'error');
                        }
                      },
                      'Cancel registration'
                    ),
                  text: 'Cancel',
                })
              )
            )
          );
        })
      )
    );
  }

  function ProfileView(u) {
    const count = DB.d.regs.filter((r) => r.userId === u.id).length;
    return h(
      'div',
      {},
      h('h1', { text: 'My profile' }),
      h(
        'div',
        { class: 'panel' },
        h('p', { text: `Email: ${u.email}` }),
        h('p', { text: `Member since: ${new Date(u.created).toLocaleDateString()}` }),
        h('p', { text: `Active registrations: ${count}` }),
        Form(
          [
            { name: 'name', label: 'Full name', value: u.name, rules: [V.min('Name', 2)] },
            { name: 'phone', label: 'Phone (optional)', value: u.phone, rules: [V.phone] },
          ],
          'Save profile',
          (v) => {
            u.name = v.name.trim();
            u.phone = v.phone.trim();
            DB.save();
            toast('Profile updated.');
            render();
          }
        )
      )
    );
  }

  /* ========== 12. ADMIN DASHBOARD ========== */
  function DashView() {
    const { events, regs, users } = DB.d;
    const parts = users.filter((u) => u.role === 'participant').length;
    const cap = events.reduce((a, e) => a + e.maxSeats, 0);
    const fill = cap ? Math.round((regs.length / cap) * 100) : 0;

    const bar = (label, val, max, text) =>
      h(
        'div',
        { class: 'bar' },
        h('div', {}, h('span', { text: label }), h('span', { text })),
        h('div', { class: 'meter' }, h('i', { style: `width:${max ? Math.round((val / max) * 100) : 0}%` }))
      );

    const stat = (n, l) => h('div', { class: 'stat' }, h('b', { text: n }), h('span', { text: l }));

    const cats = Object.keys(CATS)
      .map((c) => [c, regs.filter((r) => evById(r.eventId).category === c).length])
      .filter((x) => x[1]);

    const recent = [...regs].sort((a, b) => b.at - a.at).slice(0, 5);

    return h(
      'div',
      {},
      h('h1', { text: 'Analytics dashboard' }),
      h(
        'div',
        { class: 'stats' },
        stat(events.length, 'Total events'),
        stat(events.filter((e) => e.status === 'published').length, 'Published'),
        stat(parts, 'Participants'),
        stat(regs.length, 'Registrations'),
        stat(`${fill}%`, 'Overall seats filled')
      ),
      h(
        'div',
        { class: 'cols' },
        h(
          'div',
          { class: 'panel' },
          h('h3', { text: 'Seat fill by event' }),
          events.length
            ? events.map((e) => bar(e.title, e.registered, e.maxSeats, `${e.registered}/${e.maxSeats}`))
            : h('p', { class: 'mut', text: 'No events.' })
        ),
        h(
          'div',
          { class: 'panel' },
          h('h3', { text: 'Registrations by category' }),
          cats.length
            ? cats.map(([c, n]) => bar(c, n, regs.length, String(n)))
            : h('p', { class: 'mut', text: 'No registrations yet.' }),
          h('h3', { text: 'Recent registrations' }),
          recent.length
            ? recent.map((r) =>
                h('p', { class: 'mut', text: `${userById(r.userId).name} → ${evById(r.eventId).title}` })
              )
            : h('p', { class: 'mut', text: 'None yet.' })
        )
      )
    );
  }

  function openEventForm(ev) {
    let close;
    const dateRule = (v) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return 'Choose a valid date.';
      return ev || v >= today() || 'Date cannot be in the past.';
    };

    const form = Form(
      [
        { name: 'title', label: 'Event title', value: ev && ev.title, rules: [V.min('Title', 3)] },
        { name: 'category', label: 'Category', type: 'select', options: Object.keys(CATS), value: ev && ev.category },
        { name: 'date', label: 'Date', type: 'date', value: ev && ev.date, rules: [dateRule] },
        { name: 'time', label: 'Time', type: 'time', value: ev && ev.time, rules: [V.req('Time')] },
        { name: 'venue', label: 'Venue', value: ev && ev.venue, rules: [V.min('Venue', 2)] },
        {
          name: 'maxSeats',
          label: 'Maximum participants',
          type: 'number',
          min: 1,
          max: 10000,
          value: ev ? ev.maxSeats : 50,
          rules: [(v) => (/^\d+$/.test(v) && +v >= 1 && +v <= 10000) || 'Enter a whole number from 1 to 10000.'],
        },
        { name: 'status', label: 'Status', type: 'select', options: ['published', 'draft'], value: ev ? ev.status : 'draft' },
        { name: 'description', label: 'Description', type: 'textarea', value: ev && ev.description, rules: [V.min('Description', 10)] },
      ],
      ev ? 'Save changes' : 'Create event',
      (v) => {
        Ev.save(v, ev && ev.id);
        close();
        toast(ev ? 'Event updated.' : 'Event created.');
        render();
      },
      () => close()
    );

    close = modal(ev ? 'Edit event' : 'Create event', form);
  }

  function RegTable(getRegs, showEvent, after) {
    const wrap = h('div', { class: 'tw' });
    wrap.draw = () => {
      const rows = getRegs();
      wrap.replaceChildren(
        rows.length
          ? h(
              'table',
              {},
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  ['Participant', 'Email', showEvent && 'Event', 'Ticket', 'Registered', '']
                    .filter(Boolean)
                    .map((t) => h('th', { text: t }))
                )
              ),
              h(
                'tbody',
                {},
                rows.map((r) => {
                  const u = userById(r.userId);
                  const e = evById(r.eventId);
                  return h(
                    'tr',
                    {},
                    h('td', { text: u.name }),
                    h('td', { text: u.email }),
                    showEvent && h('td', { text: e.title }),
                    h('td', { text: r.ticket }),
                    h('td', { text: new Date(r.at).toLocaleDateString() }),
                    h(
                      'td',
                      {},
                      h('button', {
                        class: 'btn danger sm',
                        text: 'Remove',
                        onclick: () =>
                          confirmBox(
                            `Remove ${u.name} from "${e.title}"?`,
                            () => {
                              try {
                                Reg.cancel(r.id, true);
                                toast('Registration removed.');
                                after();
                              } catch (x) {
                                toast(x.message, 'error');
                              }
                            },
                            'Remove'
                          ),
                      })
                    )
                  );
                })
              )
            )
          : h('div', { class: 'empty', text: '👥 No registrations found.' })
      );
    };
    wrap.draw();
    return wrap;
  }

  function openEventRegs(ev) {
    let close;
    const t = RegTable(
      () => DB.d.regs.filter((r) => r.eventId === ev.id),
      false,
      () => {
        render();
        t.draw();
      }
    );
    close = modal(
      `Registrations: ${ev.title}`,
      h(
        'div',
        {},
        h('p', { class: 'mut', text: `${ev.registered}/${ev.maxSeats} seats taken` }),
        t,
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => close(), text: 'Close' }))
      ),
      true
    );
  }

  function AdminEventsView() {
    const evs = [...DB.d.events].sort((a, b) => a.date.localeCompare(b.date));
    return h(
      'div',
      {},
      h('h1', { text: 'Manage events' }),
      h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => openEventForm(), text: '+ Create event' })),
      evs.length
        ? h(
            'div',
            { class: 'panel tw' },
            h(
              'table',
              {},
              h(
                'thead',
                {},
                h('tr', {}, ['Event', 'Date', 'Seats', 'Status', 'Actions'].map((t) => h('th', { text: t })))
              ),
              h(
                'tbody',
                {},
                evs.map((e) =>
                  h(
                    'tr',
                    {},
                    h('td', { text: e.title }),
                    h('td', { text: `${fmtDate(e.date)} ${e.time}` }),
                    h('td', { text: `${e.registered}/${e.maxSeats}` }),
                    h('td', {}, h('span', { class: `badge ${e.status === 'published' ? 'ok' : 'gray'}`, text: e.status })),
                    h(
                      'td',
                      {},
                      h(
                        'div',
                        { class: 'tags' },
                        h('button', { class: 'btn sec sm', onclick: () => openEventForm(e), text: 'Edit' }),
                        h('button', {
                          class: 'btn sec sm',
                          onclick: () => {
                            try {
                              toast(Ev.toggle(e.id) === 'published' ? 'Event published.' : 'Event unpublished.');
                              render();
                            } catch (x) {
                              toast(x.message, 'error');
                            }
                          },
                          text: e.status === 'published' ? 'Unpublish' : 'Publish',
                        }),
                        h('button', { class: 'btn sec sm', onclick: () => openEventRegs(e), text: 'Registrations' }),
                        h('button', {
                          class: 'btn danger sm',
                          onclick: () =>
                            confirmBox(
                              `Delete "${e.title}"? Its ${e.registered} registration(s) will be removed and participants notified.`,
                              () => {
                                try {
                                  Ev.remove(e.id);
                                  toast('Event deleted.');
                                  render();
                                } catch (x) {
                                  toast(x.message, 'error');
                                }
                              },
                              'Delete'
                            ),
                          text: 'Delete',
                        })
                      )
                    )
                  )
                )
              )
            )
          )
        : h('div', { class: 'empty', text: '🗓️ No events yet. Create your first one.' })
    );
  }

  function PeopleView() {
    const q = h('input', {
      type: 'search',
      placeholder: 'Search name, email or ticket…',
      'aria-label': 'Search participants',
      value: S.aq,
    });
    const sel = h(
      'select',
      { 'aria-label': 'Filter by event' },
      h('option', { value: 'all', text: 'All events' }),
      DB.d.events.map((e) => h('option', { value: e.id, selected: S.aev === e.id, text: e.title }))
    );
    const t = RegTable(
      () => {
        S.aq = q.value;
        S.aev = sel.value;
        const s = q.value.trim().toLowerCase();
        return DB.d.regs.filter(
          (r) =>
            (sel.value === 'all' || r.eventId === sel.value) &&
            (() => {
              const u = userById(r.userId);
              return !s || [u.name, u.email, r.ticket].some((x) => x.toLowerCase().includes(s));
            })()
        );
      },
      true,
      () => render()
    );

    q.addEventListener('input', t.draw);
    sel.addEventListener('change', t.draw);

    const code = h('input', { placeholder: 'Verify ticket code e.g. ES-ABC12345', 'aria-label': 'Ticket code' });
    const verify = () => {
      const r = DB.d.regs.find((x) => x.ticket.toLowerCase() === code.value.trim().toLowerCase());
      toast(
        r ? `✔ Valid: ${userById(r.userId).name} – ${evById(r.eventId).title}` : '✖ No registration with that ticket code.',
        r ? 'ok' : 'error'
      );
    };

    return h(
      'div',
      {},
      h('h1', { text: 'Registrations & participants' }),
      h('div', { class: 'tools' }, code, h('button', { class: 'btn sec', onclick: verify, text: 'Verify ticket' })),
      h('div', { class: 'tools' }, q, sel),
      h('div', { class: 'panel' }, t)
    );
  }

  /* ========== 13. SHELL, PUBLIC PAGE, AUTH SCREENS, RENDER ========== */
  const USER_VIEWS = { events: EventsView, mine: MineView, notes: NotesView, profile: ProfileView };
  const ADMIN_VIEWS = { dash: DashView, aevents: AdminEventsView, people: PeopleView, notes: NotesView };

  function Shell(u) {
    const admin = u.role === 'admin';
    const items = admin
      ? [
          ['dash', '📊 Dashboard'],
          ['aevents', '🗓️ Events'],
          ['people', '👥 Registrations'],
          ['notes', '🔔 Notifications'],
        ]
      : [
          ['events', '🎟️ Events'],
          ['mine', '✅ My Registrations'],
          ['notes', '🔔 Notifications'],
          ['profile', '👤 Profile'],
        ];

    if (!items.some((i) => i[0] === S.view)) S.view = items[0][0];

    const unread = DB.d.notes.filter((n) => n.userId === (admin ? 'admin' : u.id) && !n.read).length;

    const nav = h(
      'nav',
      { class: 'nav', 'aria-label': 'Main navigation' },
      items.map(([k, l]) =>
        h(
          'button',
          {
            class: `navb${S.view === k ? ' on' : ''}`,
            'aria-current': S.view === k ? 'page' : null,
            onclick: () => go(k),
          },
          l,
          k === 'notes' && unread ? h('span', { class: 'dot', text: unread }) : null
        )
      )
    );

    const top = h(
      'header',
      { class: 'top' },
      h('div', { class: 'brand' }, 'Event', h('b', { text: 'Sphere' })),
      !admin && nav,
      h('div', { class: 'sp' }),
      h('span', { text: `${u.name} (${u.role})` }),
      h('button', {
        class: 'btn sec sm',
        text: 'Logout',
        onclick: () => {
          Auth.logout();
          S.view = '';
          toast('Logged out.');
          render();
        },
      })
    );

    const content = h('main', { class: 'content', id: 'main' }, (admin ? ADMIN_VIEWS : USER_VIEWS)[S.view](u));
    return admin
      ? h('div', {}, top, h('div', { class: 'layout' }, h('aside', { class: 'side' }, nav), content))
      : h('div', {}, top, content);
  }

  function Public() {
    const pub = DB.d.events.filter((e) => e.status === 'published').sort((a, b) => a.date.localeCompare(b.date));
    return h(
      'div',
      {},
      h(
        'header',
        { class: 'top' },
        h('div', { class: 'brand' }, 'Event', h('b', { text: 'Sphere' })),
        h('div', { class: 'sp' }),
        h('button', { class: 'btn sec sm', onclick: openLogin, text: 'Login' }),
        h('button', { class: 'btn sm', onclick: openSignup, text: 'Sign up' })
      ),
      h(
        'section',
        { class: 'hero' },
        h('h1', { text: 'Every event. One platform.' }),
        h('p', {
          text: 'Discover events, register in seconds and get a QR ticket. Organisers manage events, seats and participants from one dashboard.',
        }),
        h('button', { class: 'btn', onclick: openSignup, text: 'Get started' })
      ),
      h(
        'main',
        { class: 'content' },
        h('div', {
          class: 'note',
          text: 'Demo build: data is stored in this browser only. Demo logins — Admin: admin@eventsphere.demo / Admin@123 · Participant: demo@eventsphere.demo / Demo@123',
        }),
        h('h2', { text: 'Upcoming events' }),
        h(
          'div',
          { class: 'grid' },
          pub.length ? pub.map((e) => EventCard(e, null)) : h('div', { class: 'empty', text: 'No events published yet.' })
        )
      )
    );
  }

  function afterLogin(u) {
    S.view = '';
    toast(`Welcome, ${u.name}!`);
    render();
  }

  function openLogin() {
    let close;
    const form = Form(
      [
        { name: 'email', label: 'Email', type: 'email', ac: 'username', rules: [V.email] },
        { name: 'password', label: 'Password', type: 'password', ac: 'current-password', rules: [V.req('Password')] },
      ],
      'Login',
      (v) => {
        const u = Auth.login(v.email, v.password);
        close();
        afterLogin(u);
      },
      () => close()
    );

    close = modal(
      'Login',
      h(
        'div',
        {},
        form,
        h('div', { class: 'note', text: 'Demo authentication only (LocalStorage). Not secure — production needs a server.' }),
        h(
          'p',
          {},
          'New here? ',
          h('a', {
            href: '#',
            onclick: (e) => {
              e.preventDefault();
              close();
              openSignup();
            },
            text: 'Create an account',
          })
        )
      )
    );
  }

  function openSignup() {
    let close;
    const form = Form(
      [
        { name: 'name', label: 'Full name', ac: 'name', rules: [V.min('Name', 2)] },
        { name: 'email', label: 'Email', type: 'email', ac: 'email', rules: [V.email] },
        { name: 'phone', label: 'Phone (optional)', type: 'tel', ac: 'tel', rules: [V.phone] },
        { name: 'password', label: 'Password', type: 'password', ac: 'new-password', rules: [V.password] },
        {
          name: 'confirm',
          label: 'Confirm password',
          type: 'password',
          ac: 'new-password',
          rules: [(v, all) => v === all.password || 'Passwords do not match.'],
        },
      ],
      'Create account',
      (v) => {
        const u = Auth.signup(v);
        close();
        afterLogin(u);
      },
      () => close()
    );

    close = modal(
      'Create participant account',
      h('div', {}, form, h('div', { class: 'note', text: 'Demo authentication only. Admin accounts cannot be self-registered.' }))
    );
  }

  function render() {
    const root = $('#app');
    if (!root) return;
    try {
      const u = Auth.current();
      root.replaceChildren(u ? Shell(u) : Public());
    } catch (e) {
      console.error(e);
      root.replaceChildren(
        h(
          'div',
          { class: 'content' },
          h(
            'div',
            { class: 'empty' },
            h('p', { text: `Something went wrong: ${e.message}` }),
            h('button', {
              class: 'btn',
              text: 'Reset demo data',
              onclick: () => {
                localStorage.removeItem(KEY);
                localStorage.removeItem(SKEY);
                location.reload();
              },
            })
          )
        )
      );
    }
  }

  /* ========== 14. APPLICATION INITIALISATION ========== */
  function boot() {
    document.head.append(h('style', { text: CSS }));
    document.title = 'EventSphere';
    if (!$('meta[name=viewport]')) {
      document.head.append(h('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }));
    }
    let root = $('#app');
    if (!root) {
      root = h('div', { id: 'app' });
      document.body.append(root);
    }
    root.append(h('div', { class: 'spin', role: 'status', 'aria-label': 'Loading' }));
    DB.load();
    setTimeout(render, 400);
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) {
        DB.load();
        render();
      }
    });
    window.addEventListener('error', (e) => toast(`Unexpected error: ${e.message}`, 'error'));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();