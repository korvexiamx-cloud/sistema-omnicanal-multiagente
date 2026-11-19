/*!
 * el operador · Chat web — widget para la página del negocio.
 * Uso: <script src="https://TU-CRM/webchat.js" data-key="LLAVE_DEL_SITIO" async></script>
 * Sin dependencias. Se dibuja dentro de un Shadow DOM para no chocar con los estilos de la página.
 */
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script) {
    var all = document.getElementsByTagName("script");
    for (var i = all.length - 1; i >= 0; i--) {
      if (all[i].getAttribute("data-key") && /webchat\.js/.test(all[i].src)) {
        script = all[i];
        break;
      }
    }
  }
  if (!script) return;
  var key = script.getAttribute("data-key");
  if (!key || window.__crmWebchat) return;
  window.__crmWebchat = true;
  var base = new URL(script.src).origin + "/api/public/webchat/" + encodeURIComponent(key);

  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    // eslint-disable-next-line
    } catch (e) {
      /* sin almacenamiento: el chat funciona, pero no recuerda al visitante */
    }
    return null;
  }
  function rand(bytes) {
    var a = new Uint8Array(bytes);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map
      .call(a, function (b) {
        return ("0" + b.toString(16)).slice(-2);
      })
      .join("");
  }
  var visitor = store("kx_wc_v_" + key);
  if (!/^[a-f0-9]{32}$/.test(visitor || "")) {
    visitor = rand(16);
    store("kx_wc_v_" + key, visitor);
  }

  fetch(base + "/config")
    .then(function (r) {
      return r.ok ? r.json() : null;
    })
    .then(function (cfg) {
      if (cfg) start(cfg);
    })
    .catch(function () {
      /* el chat simplemente no aparece */
    });

  function start(cfg) {
    var host = document.createElement("div");
    host.setAttribute("data-crm-webchat", "");
    document.body.appendChild(host);
    var root = host.attachShadow({ mode: "open" });
    var side = cfg.position === "left" ? "left" : "right";
    var color = /^#[0-9a-fA-F]{6}$/.test(cfg.color) ? cfg.color : "#0d5bff";
    root.innerHTML =
      "<style>" +
      ":host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
      ".btn{position:fixed;bottom:20px;" + side + ":20px;width:64px;height:64px;border-radius:50%;border:0;padding:0;background:" + color + ";color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:2147483646;display:flex;align-items:center;justify-content:center;animation:kxpulse 2.6s ease-out infinite,kxbob 5s ease-in-out infinite;transition:transform .2s}" +
      ".btn:hover{animation-play-state:paused;transform:scale(1.08)}" +
      ".tip{position:fixed;bottom:30px;" + side + ":96px;max-width:min(220px,calc(100vw - 130px));background:#fff;color:#111;border-radius:14px;padding:9px 30px 9px 14px;font-size:14px;font-weight:600;line-height:1.3;box-shadow:0 6px 22px rgba(0,0,0,.22);z-index:2147483645;cursor:pointer;display:none;opacity:0;transform:translateX(" + (side === "left" ? "-" : "") + "10px);transition:opacity .35s,transform .35s}" +
      ".tip.on{display:block}.tip.show{opacity:1;transform:none}" +
      ".tip:after{content:'';position:absolute;top:50%;" + (side === "left" ? "left" : "right") + ":-6px;margin-top:-6px;width:12px;height:12px;background:#fff;transform:rotate(45deg);border-radius:2px}" +
      ".tip .tx{position:absolute;top:3px;right:6px;background:none;border:0;color:#9ca3af;font-size:16px;line-height:1;cursor:pointer;padding:2px 4px}" +
      ".btn svg{width:28px;height:28px;fill:#fff}" +
      // El logo completo (sin recortar), centrado dentro del círculo con un margen.
      ".btn img.lg{width:100%;height:100%;border-radius:50%;object-fit:contain;padding:4px;background:#fff}" +
      "@keyframes kxpulse{0%{box-shadow:0 6px 20px rgba(0,0,0,.25),0 0 0 0 " + color + "99}70%{box-shadow:0 6px 20px rgba(0,0,0,.25),0 0 0 16px " + color + "00}100%{box-shadow:0 6px 20px rgba(0,0,0,.25),0 0 0 0 " + color + "00}}" +
      "@keyframes kxbob{0%,86%,100%{transform:translateY(0)}90%{transform:translateY(-7px)}94%{transform:translateY(0)}97%{transform:translateY(-3px)}}" +
      "@media (prefers-reduced-motion:reduce){.btn{animation:none}}" +
      ".head .lg{width:30px;height:30px;border-radius:50%;object-fit:contain;padding:2px;background:#fff;margin-right:10px;flex:none}" +
      ".head .l{display:flex;align-items:center;min-width:0}" +
      ".dot{position:absolute;top:2px;right:2px;min-width:16px;height:16px;border-radius:8px;background:#e11d48;color:#fff;font-size:11px;line-height:16px;text-align:center;padding:0 4px;display:none}" +
      ".box{position:fixed;bottom:96px;" + side + ":20px;width:360px;max-width:calc(100vw - 24px);height:520px;max-height:calc(100vh - 110px);background:#fff;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden;z-index:2147483647;color:#111}" +
      ".box.open{display:flex}" +
      ".head{background:" + color + ";color:#fff;padding:14px 16px;font-weight:600;font-size:15px;display:flex;justify-content:space-between;align-items:center}" +
      ".x{background:none;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:0 2px}" +
      ".msgs{flex:1;overflow-y:auto;padding:14px;background:#f6f7f9;display:flex;flex-direction:column;gap:8px}" +
      ".m{max-width:82%;padding:8px 12px;border-radius:14px;font-size:14px;line-height:1.4;white-space:pre-wrap;word-break:break-word}" +
      ".m.v{align-self:flex-end;background:" + color + ";color:#fff;border-bottom-right-radius:4px}" +
      ".pic{display:block;max-width:100%;max-height:220px;border-radius:10px;margin:2px 0 6px}" +
      ".aud{display:block;width:100%;max-width:240px;margin:2px 0 6px}" +
      ".doc{display:block;color:inherit;text-decoration:underline;margin:2px 0 6px;word-break:break-all}" +
      ".m.t{align-self:flex-start;background:#fff;border:1px solid #e5e7eb;border-bottom-left-radius:4px}" +
      ".name{padding:10px 12px;border-top:1px solid #e5e7eb;background:#fff}" +
      ".name[hidden]{display:none}" +
      "form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #e5e7eb;background:#fff}" +
      "input{flex:1;width:100%;border:1px solid #d1d5db;border-radius:10px;padding:9px 11px;font-size:14px;outline:none;color:#111;background:#fff}" +
      "input:focus{border-color:" + color + "}" +
      ".send{background:" + color + ";color:#fff;border:0;border-radius:10px;padding:0 14px;font-size:14px;cursor:pointer}" +
      ".send:disabled{opacity:.5;cursor:default}" +
      "</style>" +
      '<div class="tip" role="button"><span class="tt"></span><button class="tx" aria-label="Cerrar aviso">&times;</button></div>' +
      '<button class="btn" aria-label="Abrir chat"><svg viewBox="0 0 24 24"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg><span class="dot"></span></button>' +
      '<div class="box" role="dialog" aria-label="Chat"><div class="head"><span class="l"><span class="hl"></span><span class="ttl"></span></span><button class="x" aria-label="Cerrar">&times;</button></div>' +
      '<div class="msgs"></div>' +
      '<div class="name" hidden><input class="nm" maxlength="60" placeholder="Tu nombre (opcional)"></div>' +
      '<form><input class="in" maxlength="2000" placeholder="Escribe tu mensaje…" autocomplete="off"><button class="send" type="submit">Enviar</button></form></div>';

    var $ = function (s) {
      return root.querySelector(s);
    };
    var btn = $(".btn"),
      box = $(".box"),
      msgs = $(".msgs"),
      input = $(".in"),
      form = $("form"),
      dot = $(".dot");
    var nameBox = $(".name"),
      nameIn = $(".nm");
    $(".ttl").textContent = cfg.title || "Chat";
    // Logo del negocio (el de Marca): en el botón y en el encabezado. Si no carga, queda el ícono de siempre.
    if (cfg.logo) {
      var big = new Image();
      big.className = "lg";
      big.alt = "";
      big.onload = function () {
        var svg = btn.querySelector("svg");
        if (svg) svg.style.display = "none";
        btn.insertBefore(big, btn.firstChild);
        var small = new Image();
        small.className = "lg";
        small.alt = "";
        small.src = cfg.logo;
        $(".hl").appendChild(small);
      };
      big.src = cfg.logo;
    }
    nameBox.hidden = !(cfg.askName && !store("kx_wc_n_" + key));

    var seen = {},
      after = null,
      open = false,
      unread = 0,
      timer = null,
      welcomed = false;

    var origin = new URL(script.src).origin;
    // Archivo del negocio (foto, video, audio, PDF): la ruta lleva la llave del visitante, que es lo que lo protege.
    function mediaNode(media) {
      var url = origin + media.path + "?v=" + visitor;
      var el;
      if (media.kind === "image") {
        el = document.createElement("a");
        el.href = url;
        el.target = "_blank";
        el.rel = "noopener";
        var img = new Image();
        img.src = url;
        img.alt = media.name || "";
        img.className = "pic";
        img.onload = function () { msgs.scrollTop = msgs.scrollHeight; };
        el.appendChild(img);
      } else if (media.kind === "video") {
        el = document.createElement("video");
        el.src = url;
        el.controls = true;
        el.preload = "metadata";
        el.className = "pic";
      } else if (media.kind === "audio") {
        el = document.createElement("audio");
        el.src = url;
        el.controls = true;
        el.className = "aud";
      } else {
        el = document.createElement("a");
        el.href = url;
        el.target = "_blank";
        el.rel = "noopener";
        el.className = "doc";
        el.textContent = "Descargar: " + (media.name || "archivo");
      }
      return el;
    }
    function add(cls, text, id, media) {
      if (id) {
        if (seen[id]) return false;
        seen[id] = 1;
      }
      var d = document.createElement("div");
      d.className = "m " + cls;
      if (media) d.appendChild(mediaNode(media));
      if (text) {
        var t = document.createElement("div");
        t.textContent = text;
        d.appendChild(t);
      }
      msgs.appendChild(d);
      msgs.scrollTop = msgs.scrollHeight;
      return true;
    }
    function welcome() {
      if (welcomed || !cfg.welcome) return;
      welcomed = true;
      add("t", cfg.welcome);
    }
    function setUnread(n) {
      unread = n;
      dot.style.display = n > 0 ? "block" : "none";
      dot.textContent = n > 9 ? "9+" : String(n);
    }
    // Los mensajes que escribió este navegador ya están pintados: se reconocen por su texto en cuanto
    // el servidor los devuelve (ver `mine`), para no mostrarlos dos veces.
    var mine = [];
    function poll() {
      var url = base + "/messages?v=" + visitor + (after ? "&after=" + encodeURIComponent(after) : "");
      fetch(url)
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (data) {
          if (!data || !data.messages) return;
          data.messages.forEach(function (m) {
            after = m.at;
            if (seen[m.id]) return;
            if (m.from === "visitor") {
              var k = mine.indexOf(m.text);
              if (k >= 0) {
                mine.splice(k, 1);
                seen[m.id] = 1;
                return;
              }
            }
            var fresh = add(m.from === "visitor" ? "v" : "t", m.text, m.id, m.media);
            if (fresh && m.from === "team" && !open) setUnread(unread + 1);
          });
          if (data.messages.length) welcomed = true;
        })
        .catch(function () {});
    }
    function schedule() {
      clearInterval(timer);
      timer = setInterval(poll, open && !document.hidden ? 3000 : 15000);
    }
    var tip = $(".tip");
    $(".tt").textContent = cfg.title || "Chatea con nosotros";
    var tipSeen = store("kx_wc_tip_" + key) === "1";
    function hideTip(remember) {
      tip.classList.remove("show");
      setTimeout(function () { tip.classList.remove("on"); }, 400);
      if (remember) store("kx_wc_tip_" + key, "1");
    }
    if (!tipSeen) {
      setTimeout(function () {
        if (open) return;
        tip.classList.add("on");
        setTimeout(function () { tip.classList.add("show"); }, 30);
      }, 2000);
    }
    tip.addEventListener("click", function (e) {
      if (e.target.className === "tx") { hideTip(true); return; }
      toggle(true);
    });
    function toggle(force) {
      open = typeof force === "boolean" ? force : !open;
      if (open) hideTip(true);
      box.classList.toggle("open", open);
      if (open) {
        setUnread(0);
        welcome();
        poll();
        setTimeout(function () {
          input.focus();
        }, 50);
      }
      schedule();
    }
    btn.addEventListener("click", function () {
      toggle();
    });
    $(".x").addEventListener("click", function () {
      toggle(false);
    });
    document.addEventListener("visibilitychange", schedule);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = input.value.trim();
      if (!text) return;
      var name = nameBox.hidden ? store("kx_wc_n_" + key) || "" : nameIn.value.trim();
      if (name) {
        store("kx_wc_n_" + key, name);
        nameBox.hidden = true;
      }
      input.value = "";
      var cid = rand(8);
      welcome();
      add("v", text);
      mine.push(text);
      var sendBtn = $(".send");
      sendBtn.disabled = true;
      fetch(base + "/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ v: visitor, cid: cid, text: text, name: name || undefined }),
      })
        .then(function (r) {
          if (!r.ok) {
            mine.pop();
            add("t", r.status === 429 ? "Estás escribiendo muy rápido. Intenta en un momento." : "No se pudo enviar tu mensaje. Intenta de nuevo.");
          }
        })
        .catch(function () {
          mine.pop();
          add("t", "No se pudo enviar tu mensaje. Revisa tu conexión.");
        })
        .then(function () {
          sendBtn.disabled = false;
          setTimeout(poll, 1200);
        });
    });

    // Historial: si el visitante ya había escrito antes, se recupera al cargar.
    fetch(base + "/messages?v=" + visitor)
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (data) {
        if (data && data.messages && data.messages.length) {
          welcomed = true;
          data.messages.forEach(function (m) {
            add(m.from === "visitor" ? "v" : "t", m.text, m.id, m.media);
            after = m.at;
          });
        }
        schedule();
      })
      .catch(function () {
        schedule();
      });
  }
})();
