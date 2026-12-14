(() => {
  const mobileMenuBtn = document.getElementById("mobile-menu-toggle");
  const mobileDrawer = document.getElementById("mobile-nav-drawer");
  const mobileBackdrop = document.getElementById("mobile-nav-backdrop");

  function setMobileMenuOpen(open, restoreFocus) {
    if (!mobileMenuBtn || !mobileDrawer || !mobileBackdrop) return;
    mobileMenuBtn.setAttribute("aria-expanded", String(open));
    mobileMenuBtn.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    mobileDrawer.hidden = !open;
    mobileBackdrop.hidden = !open;
    if (!open && restoreFocus) mobileMenuBtn.focus();
  }

  mobileMenuBtn?.addEventListener("click", () => {
    const isOpen = mobileMenuBtn.getAttribute("aria-expanded") === "true";
    setMobileMenuOpen(!isOpen, false);
  });
  mobileBackdrop?.addEventListener("click", () => setMobileMenuOpen(false, false));
  mobileDrawer?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMobileMenuOpen(false, false));
  });
  window.matchMedia("(min-width: 641px)").addEventListener("change", (e) => {
    if (e.matches) setMobileMenuOpen(false, false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented) return;
    if (e.key === "Escape" && mobileDrawer && !mobileDrawer.hidden) {
      setMobileMenuOpen(false, true);
    }
  });

  const toggleBtns = document.querySelectorAll("[data-theme-toggle]");
  function syncToggleLabel(mode) {
    const next = mode === "dark" ? "light" : "dark";
    const label = "Switch to " + next + " mode";
    toggleBtns.forEach((btn) => {
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
    });
  }
  syncToggleLabel(document.documentElement.dataset.theme || "light");

  toggleBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      const next = current === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      document.documentElement.style.colorScheme = next;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = next === "dark" ? "#08130e" : "#edf4f5";
      try { localStorage.setItem("travelhq.www.theme", next); } catch (e) {}
      syncToggleLabel(next);
    });
  });
})();
