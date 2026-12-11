
(() => {
    const wheel = document.querySelector("#realm-wheel");
    const ticks = wheel?.querySelector(".wheel-ticks");
    const origin = document.querySelector("#genesis");

    if (!wheel || !ticks || !origin) return;

    const api = "/api/origin-auth/";
    let shown = false;
    let signup = false;
    let authenticated = false;
    let checking = false;

    const dialog = document.createElement("dialog");
    dialog.id = "palma-glass-auth";
    dialog.setAttribute("aria-label", "PALMA account");

    dialog.innerHTML = `
      <div class="pga-card">
        <button type="button" class="pga-close"
          aria-label="Close account dialog">&times;</button>
        <div style="font-size:30px;color:#e8cc91">&#10022;</div>
        <div class="pga-brand">PALMA</div>
        <small>THE ART OF DISCOVERY</small>
        <div>
          <button type="button" id="pga-login"
            class="pga-tab pga-active">LOGIN</button>
          <button type="button" id="pga-signup"
            class="pga-tab">SIGN UP</button>
        </div>
        <h2 id="pga-title">Welcome back.</h2>
        <form id="pga-form">
          <input id="pga-name" placeholder="Full name"
            autocomplete="name" maxlength="100" hidden>
          <input id="pga-email" type="email"
            placeholder="Email address" aria-label="Email address"
            autocomplete="email" maxlength="254" required>
          <input id="pga-password" type="password"
            placeholder="Password" aria-label="Password"
            autocomplete="current-password" maxlength="128" required>
          <input id="pga-confirm" type="password"
            placeholder="Confirm password"
            autocomplete="new-password" hidden>
          <button class="pga-submit" id="pga-submit">
            Enter the Atelier ↗
          </button>
        </form>
        <p id="pga-message" role="status"
          style="font-size:13px;min-height:18px"></p>
      </div>
    `;

    document.body.appendChild(dialog);
    const q = id => document.getElementById(id);

    function mode(value) {
        signup = value;
        q("pga-name").hidden = !value;
        q("pga-name").required = value;
        q("pga-confirm").hidden = !value;
        q("pga-confirm").required = value;
        q("pga-password").autocomplete =
            value ? "new-password" : "current-password";
        q("pga-title").textContent =
            value ? "Begin your journey." : "Welcome back.";
        q("pga-submit").textContent =
            value ? "Create Account ↗" : "Enter the Atelier ↗";
        q("pga-login").classList.toggle("pga-active", !value);
        q("pga-signup").classList.toggle("pga-active", value);
        q("pga-message").textContent = "";
    }

    q("pga-login").onclick = () => mode(false);
    q("pga-signup").onclick = () => mode(true);

    dialog.querySelector(".pga-close").onclick =
        () => dialog.close();

    async function post(route, data) {
        const r = await fetch(api + route, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Palma-Auth": "1"
            },
            body: JSON.stringify(data)
        });

        const result = await r.json();

        if (!r.ok) {
            throw new Error(result.error || "Request failed.");
        }

        return result;
    }

    function addLogout() {
        if (q("palma-auth-signout")) return;

        const button = document.createElement("button");
        button.id = "palma-auth-signout";
        button.textContent = "Sign out";

        button.onclick = async () => {
            try {
                await post("logout", {});
                authenticated = false;
                button.remove();
                shown = false;
                if (window.palmaTravel) window.palmaTravel("genesis");
                else origin.scrollIntoView();
            } catch (e) {
                alert(e.message);
            }
        };

        document.body.appendChild(button);
    }

    async function show() {
        if (checking || dialog.open || authenticated) return;
        checking = true;
        try {
            const r = await fetch(api + "status", {
                cache: "no-store"
            });
            if (r.ok && (await r.json()).authenticated) {
                authenticated = true;
                addLogout();
                return;
            }
            if (!dialog.open) dialog.showModal();
        } catch (e) {
            if (!dialog.open) dialog.showModal();
        } finally {
            checking = false;
        }
    }

    q("pga-form").onsubmit = async e => {
        e.preventDefault();

        const password = q("pga-password").value;
        const message = q("pga-message");
        const button = q("pga-submit");

        if (signup && password !== q("pga-confirm").value) {
            message.textContent = "Passwords do not match.";
            return;
        }

        button.disabled = true;

        try {
            await post(signup ? "signup" : "login", {
                name: q("pga-name").value,
                email: q("pga-email").value,
                password: password
            });

            authenticated = true;
            message.textContent = "Welcome to PALMA.";
            q("pga-form").reset();
            dialog.close();
            addLogout();

            if (window.palmaTravel) {
                window.palmaTravel("sanctuary");
            } else {
                q("sanctuary")?.scrollIntoView();
            }
        } catch (err) {
            message.textContent = err.message;
        } finally {
            button.disabled = false;
        }
    };

    let lastRipple = 0;

    dialog.addEventListener("pointermove", e => {
        if (matchMedia("(prefers-reduced-motion: reduce)").matches)
            return;

        if (Date.now() - lastRipple < 160) return;

        lastRipple = Date.now();

        const ripple = document.createElement("span");
        ripple.className = "pga-ripple";
        ripple.style.left = e.clientX + "px";
        ripple.style.top = e.clientY + "px";

        dialog.appendChild(ripple);
        setTimeout(() => ripple.remove(), 2000);
    });


    // PALMA_SIGNOUT_SESSION_FIX
    async function restoreAccountSession() {
        try {
            const response = await fetch(
                api + "status",
                {
                    cache: "no-store",
                    credentials: "same-origin"
                }
            );

            if (!response.ok) return;

            const data = await response.json();

            if (data.authenticated === true) {
                authenticated = true;
                addLogout();
            } else {
                authenticated = false;
                q("palma-auth-signout")?.remove();
            }
        } catch (error) {
            console.warn("Session check failed.");
        }
    }

    restoreAccountSession();

    window.addEventListener(
        "pageshow",
        restoreAccountSession
    );

    window.addEventListener(
        "focus",
        restoreAccountSession
    );

function complete() {
        const angle = parseFloat(
            ticks.style.transform.replace("rotate(", "")
        );

        if (angle >= 540 && !shown) {
            shown = true;
            requestAnimationFrame(() => show());
        }

        if (angle < 540) shown = false;
    }

    new MutationObserver(complete).observe(ticks, {
        attributes: true,
        attributeFilter: ["style"]
    });

    complete();
})();


// PALMA_ACCESS_CONTROL_V1
(() => {
    const origin = document.getElementById("genesis");
    const dialog = document.getElementById("palma-glass-auth");

    if (!origin || !dialog) return;

    let allowed = false;
    let sequence = 0;

    function lock(value) {
        allowed = !value;

        document.body.classList.toggle(
            "palma-account-locked", value
        );

        if (value) {
            window.scrollTo(0, 0);
        }
    }

    async function verify() {
        const current = ++sequence;

        try {
            const r = await fetch(
                "/api/origin-auth/status",
                {cache: "no-store"}
            );

            const data = r.ok ? await r.json() : {};

            if (current === sequence) {
                lock(!data.authenticated);
            }
        } catch {
            if (current === sequence) lock(true);
        }
    }

    lock(true);
    verify();

    window.addEventListener("click", e => {
        if (allowed || dialog.contains(e.target)) return;

        const link = e.target.closest(
            'a[href^="#"], [data-go], [data-tour], [data-room], #journey-next, #tour-control'
        );

        if (!link) return;

        if (
            link.getAttribute("href") === "#genesis" ||
            link.dataset.room === "genesis"
        ) return;

        e.preventDefault();
        e.stopImmediatePropagation();

        const progress = Number(
            document.getElementById("realm-progress")?.value || 0
        );

        if (progress >= 100) {
            if (!dialog.open) dialog.showModal();
        } else {
            origin.scrollIntoView();
        }
    }, true);

    dialog.addEventListener("close", verify);

    let previous = Boolean(
        document.getElementById("palma-auth-signout")
    );

    new MutationObserver(() => {
        const current = Boolean(
            document.getElementById("palma-auth-signout")
        );

        if (current !== previous) {
            previous = current;
            if (!current) lock(true);
            verify();
        }
    }).observe(document.body, {childList: true});

    window.addEventListener("pageshow", verify);
})();


// PALMA_FINAL_LOCK_V3
(() => {
    let revision = 0;
    let authenticated = false;

    function applyLock(locked) {
        authenticated = !locked;

        document.body.classList.toggle(
            "palma-account-locked", locked
        );

        document.documentElement.classList.toggle(
            "palma-hard-lock", locked
        );

        document.querySelectorAll("main > *").forEach(el => {
            if (el.id !== "genesis") {
                el.inert = locked;
            }
        });

        if (locked) window.scrollTo(0, 0);
    }

    async function verifySession() {
        const id = ++revision;

        try {
            const response = await fetch(
                "/api/origin-auth/status",
                {
                    cache: "no-store",
                    credentials: "same-origin"
                }
            );

            const data = response.ok
                ? await response.json()
                : {};

            if (id === revision) {
                applyLock(data.authenticated !== true);
            }
        } catch {
            if (id === revision) applyLock(true);
        }
    }

    applyLock(true);
    verifySession();

    document.addEventListener("submit", () => {
        setTimeout(verifySession, 500);
        setTimeout(verifySession, 1500);
    }, true);

    document.addEventListener("click", e => {
        if (e.target.closest("#palma-auth-signout")) {
            setTimeout(verifySession, 300);
            setTimeout(verifySession, 1000);
        }
    }, true);

    let lastLogout = Boolean(
        document.getElementById("palma-auth-signout")
    );

    new MutationObserver(() => {
        const current = Boolean(
            document.getElementById("palma-auth-signout")
        );

        if (current !== lastLogout) {
            lastLogout = current;
            verifySession();
        }
    }).observe(document.body, {childList: true});

    window.addEventListener("pageshow", verifySession);
    window.addEventListener("focus", verifySession);

    setInterval(verifySession, 3000);
})();


// PALMA_PREMIUM_ACCOUNT_MENU
(() => {
    function syncMenu() {
        const logout = document.getElementById("palma-auth-signout");
        const existing = document.getElementById("palma-account-menu");

        if (!logout) {
            if (existing) existing.remove();
            return;
        }

        if (existing) return;

        const account = document.createElement("div");
        account.id = "palma-account-menu";

        account.innerHTML = `
          <button type="button" class="pa-trigger"
            aria-label="Account menu"
            aria-expanded="false">
            <svg width="22" height="22" viewBox="0 0 24 24"
                 fill="none" stroke="currentColor" stroke-width="1.4">
              <circle cx="12" cy="8" r="3.5"/>
              <path d="M5 21v-2a7 7 0 0 1 14 0v2"/>
            </svg>
            <span>ACCOUNT</span>
            <span>&#8964;</span>
          </button>
          <div class="pa-dropdown" hidden>
            <small>YOUR ACCOUNT</small>
            <h3>Welcome back.</h3>
            <p class="pa-status">
              <i></i> Signed in
            </p>
            <div class="pa-divider"></div>
            <button type="button" class="pa-logout">
              <svg width="18" height="18"
                   viewBox="0 0 24 24" fill="none"
                   stroke="currentColor" stroke-width="1.5">
                <path d="M10 17l5-5-5-5M15 12H3"/>
                <path d="M14 3h7v18h-7"/>
              </svg>
              Sign out
            </button>
          </div>
        `;

        const trigger = account.querySelector(".pa-trigger");
        const menu = account.querySelector(".pa-dropdown");

        function closeMenu() {
            menu.hidden = true;
            trigger.setAttribute("aria-expanded", "false");
        }

        trigger.onclick = () => {
            menu.hidden = !menu.hidden;
            trigger.setAttribute("aria-expanded", String(!menu.hidden));
        };

        account.querySelector(".pa-logout").onclick = () => {
            closeMenu();
            document.getElementById("palma-auth-signout")?.click();
        };

        account.addEventListener("keydown", e => {
            if (e.key === "Escape") {
                closeMenu();
                trigger.focus();
            }
        });

        document.body.appendChild(account);
    }

    document.addEventListener("click", e => {
        const account = document.getElementById("palma-account-menu");

        if (account && !account.contains(e.target)) {
            account.querySelector(".pa-dropdown").hidden = true;
            account.querySelector(".pa-trigger")
                .setAttribute("aria-expanded", "false");
        }
    });

    new MutationObserver(syncMenu).observe(
        document.body,
        {childList: true}
    );

    syncMenu();
})();
