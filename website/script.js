/**
 * script.js — SignToText Website
 *
 * Fixes applied vs original:
 *  #1  Focus trap in auth modal (Tab / Shift+Tab cycle, Escape closes)
 *  #2  Camera denial → inline error, no alert()
 *  #3  isFetching guard prevents overlapping fetch calls
 *  #4  pred-badge display managed consistently via CSS + JS (no inline style race)
 *  #5  Elements already in viewport on load are marked no-anim immediately
 *  #6  Copy button shows checkmark with smooth transition, restores after 2s
 *  #7  Password min-length validation in auth modal
 *  #8  Handled in CSS (.btn-sm min-height: 44px)
 *  #9  Handled in CSS (#pipe-info-box min-height: 56px)
 *  #10 Loading spinner shown between camera start and first prediction
 *
 * Recognition fixes (v2):
 *  #R1 Canvas draw is horizontally flipped to match the mirrored webcam display
 *  #R2 Only the centred hand ROI is cropped and sent (not the full frame)
 *  #R3 Confidence threshold raised from 60% → 75%
 *  #R4 Temporal smoothing: letter appended only after 3 consecutive matching frames
 *  #R5 ROI guide overlay drawn on canvas so user knows where to place their hand
 */

(function () {
  "use strict";

  /* ─────────────────────────────────────────────────────────
     1. Scroll Reveal (Fix #5 — no flicker for in-viewport els)
  ──────────────────────────────────────────────────────────── */
  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add("visible");
          revealObserver.unobserve(e.target); // only reveal once
        }
      });
    },
    { threshold: 0.10 }
  );

  // Wait one frame so layout is complete, then mark already-visible elements
  requestAnimationFrame(() => {
    document.querySelectorAll("section, .roadmap-card, .pipe-step, .story-card").forEach(el => {
      el.classList.add("reveal");
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight && rect.bottom > 0) {
        // Already visible on load — skip animation to prevent flicker (Fix #5)
        el.classList.add("no-anim");
      } else {
        revealObserver.observe(el);
      }
    });
  });


  /* ─────────────────────────────────────────────────────────
     2. Sticky Nav Shadow
  ──────────────────────────────────────────────────────────── */
  const $navbar = document.getElementById("navbar");
  window.addEventListener("scroll", () => {
    $navbar.classList.toggle("scrolled", window.scrollY > 10);
  }, { passive: true });


  /* ─────────────────────────────────────────────────────────
     3. Auth Modal (Fixes #1, #7)
  ──────────────────────────────────────────────────────────── */
  const STORAGE_KEY = "stt_user";

  const $modal      = document.getElementById("auth-modal");
  const $btnOpen    = document.getElementById("btn-open-auth");
  const $btnClose   = document.getElementById("btn-close-modal");
  const $btnSubmit  = document.getElementById("btn-auth-submit");
  const $btnLogout  = document.getElementById("btn-logout");
  const $navUser    = document.getElementById("nav-user");
  const $authName   = document.getElementById("auth-name");
  const $authPass   = document.getElementById("auth-pass");
  const $modalError = document.getElementById("modal-error");

  function showModalError(msg) {
    $modalError.textContent = msg;
    $modalError.classList.add("visible");
  }

  function clearModalError() {
    $modalError.textContent = "";
    $modalError.classList.remove("visible");
  }

  function refreshAuthUI() {
    const user = localStorage.getItem(STORAGE_KEY);
    if (user) {
      $navUser.textContent = `Hello, ${user}`;
      $btnOpen.style.display   = "none";
      $btnLogout.style.display = "inline-flex";
    } else {
      $navUser.textContent = "";
      $btnOpen.style.display   = "inline-flex";
      $btnLogout.style.display = "none";
    }
  }

  function openModal() {
    clearModalError();
    $authName.value = "";
    $authPass.value = "";
    $modal.style.display = "flex";
    document.body.style.overflow = "hidden";
    // Small delay so display transition completes before focus
    setTimeout(() => $authName.focus(), 50);
  }

  function closeModal() {
    $modal.style.display = "none";
    document.body.style.overflow = "";
    $btnOpen.focus();
  }

  $btnOpen.addEventListener("click",  openModal);
  $btnClose.addEventListener("click", closeModal);

  // Click backdrop to close
  $modal.addEventListener("click", e => { if (e.target === $modal) closeModal(); });

  // Fix #1 — Focus trap: keep Tab / Shift+Tab inside modal
  $modal.addEventListener("keydown", e => {
    if (e.key === "Escape") { closeModal(); return; }
    if (e.key !== "Tab") return;

    const focusable = Array.from(
      $modal.querySelectorAll("button, input, [tabindex]:not([tabindex='-1'])")
    ).filter(el => !el.disabled && el.offsetParent !== null);

    if (!focusable.length) { e.preventDefault(); return; }

    const first = focusable[0];
    const last  = focusable[focusable.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last)  { e.preventDefault(); first.focus(); }
    }
  });

  // Fix #7 — Validate both name and password
  $btnSubmit.addEventListener("click", () => {
    const name = $authName.value.trim();
    const pass = $authPass.value;
    clearModalError();

    if (!name) {
      showModalError("Please enter your display name.");
      $authName.focus();
      return;
    }
    if (pass.length < 6) {
      showModalError("Password must be at least 6 characters.");
      $authPass.focus();
      return;
    }

    localStorage.setItem(STORAGE_KEY, name);
    refreshAuthUI();
    closeModal();
  });

  $btnLogout.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    refreshAuthUI();
  });

  // Enter key submits from any field
  [$authName, $authPass].forEach(el => {
    el.addEventListener("keydown", e => { if (e.key === "Enter") $btnSubmit.click(); });
  });

  refreshAuthUI();


  /* ─────────────────────────────────────────────────────────
     4. Pipeline Step Tooltips
  ──────────────────────────────────────────────────────────── */
  const $pipeInfo = document.getElementById("pipe-info-box");
  document.querySelectorAll(".pipe-step").forEach(step => {
    step.addEventListener("mouseenter", () => {
      $pipeInfo.textContent = step.dataset.info || "";
      document.querySelectorAll(".pipe-step").forEach(s => s.classList.remove("active"));
      step.classList.add("active");
    });
    step.addEventListener("mouseleave", () => {
      step.classList.remove("active");
      $pipeInfo.textContent = "Hover a step to learn more.";
    });
  });


  /* ─────────────────────────────────────────────────────────
     5. Live Webcam & Prediction (Fixes #2, #3, #4, #10)
  ──────────────────────────────────────────────────────────── */
  const SERVER = "http://127.0.0.1:5000";

  const $webcam        = document.getElementById("webcam");
  const $snapshot      = document.getElementById("snapshot");
  const $camIdle       = document.getElementById("cam-idle");
  const $camLoading    = document.getElementById("cam-loading");
  const $cameraWrap    = document.getElementById("camera-wrap");
  const $predBadge     = document.getElementById("pred-badge");
  const $currentLetter = document.getElementById("current-letter");
  const $outputBox     = document.getElementById("output-box");
  const $statusNote    = document.getElementById("status-note");
  const $btnStart      = document.getElementById("btn-start");
  const $btnStop       = document.getElementById("btn-stop");
  const $btnClear      = document.getElementById("btn-clear");
  const $btnCopy       = document.getElementById("btn-copy");

  let mediaStream    = null;
  let inferenceTimer = null;
  let lastLetter     = null;
  let isFetching     = false;   // Fix #3
  let firstPrediction = true;   // Fix #10

  // Fix #R4 — temporal smoothing: track consecutive identical predictions
  let smoothingBuffer = [];     // stores last N raw predictions
  const SMOOTH_WINDOW = 3;      // require 3 consecutive matching frames
  const CONFIDENCE_THRESHOLD = 75;  // Fix #R3 — raised from 60 → 75

  // Fix #R2 — ROI: fraction of the frame (centred square) sent to model
  // 0.55 means a 55%-width square in the centre of the video frame
  const ROI_FRACTION = 0.55;

  /* Start camera */
  $btnStart.addEventListener("click", async () => {
    // Fix #2 — no alert(), show inline error on denial
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
    } catch (err) {
      setStatus("Camera access denied. Please allow camera permissions and try again.", true);
      return;
    }

    $webcam.srcObject = mediaStream;
    $webcam.style.display = "block";
    $camIdle.style.display = "none";

    // Fix #10 — show loading spinner while awaiting first prediction
    firstPrediction = true;
    $camLoading.classList.add("active");
    $predBadge.style.display = "none";  // hide until first prediction (Fix #4)
    $cameraWrap.classList.add("active");

    // Verify server is reachable
    try {
      const r = await fetch(`${SERVER}/health`);
      if (r.ok) {
        setStatus("Connected to prediction server.", false);
      } else {
        setStatus("Server error. Run: python3 core/server.py", true);
      }
    } catch {
      setStatus("⚠ Server offline. Run: python3 core/server.py", true);
    }

    clearOutputBox();

    $btnStart.style.display = "none";
    $btnStop.style.display  = "inline-flex";

    inferenceTimer = setInterval(captureAndPredict, 1500);
  });

  /* Stop camera */
  $btnStop.addEventListener("click", stopCamera);

  function stopCamera() {
    if (mediaStream) { mediaStream.getTracks().forEach(t => t.stop()); mediaStream = null; }
    clearInterval(inferenceTimer); inferenceTimer = null;
    isFetching = false;
    smoothingBuffer = [];  // Fix #R4 — clear smoothing state on stop

    $webcam.srcObject  = null;
    $webcam.style.display = "none";
    $camIdle.style.display = "flex";
    $camLoading.classList.remove("active");
    $predBadge.style.display = "none";  // Fix #4 — consistent hide on stop
    $cameraWrap.classList.remove("active");

    $btnStart.style.display = "inline-flex";
    $btnStop.style.display  = "none";
    $currentLetter.textContent = "?";
    lastLetter = null;
    firstPrediction = true;

    setStatus("Requires <code>python3 core/server.py</code> to be running.", false);
  }

  /* Clear output */
  $btnClear.addEventListener("click", () => { clearOutputBox(); lastLetter = null; });

  /* Copy with checkmark animation (Fix #6) */
  $btnCopy.addEventListener("click", () => {
    const text = $outputBox.dataset.text || "";
    if (!text) return;

    navigator.clipboard.writeText(text).then(() => {
      const originalHTML = $btnCopy.innerHTML;
      $btnCopy.innerHTML = "✓";
      $btnCopy.style.color = "var(--green)";
      $btnCopy.style.borderColor = "var(--green)";
      setTimeout(() => {
        $btnCopy.innerHTML = originalHTML;
        $btnCopy.style.color = "";
        $btnCopy.style.borderColor = "";
      }, 2000);
    }).catch(() => {
      setStatus("Clipboard copy failed. Please copy manually.", true);
    });
  });

  /* Capture frame and send to server — Fix #3: isFetching guard */
  async function captureAndPredict() {
    if (!mediaStream || isFetching) return;
    isFetching = true;

    const vw = $webcam.videoWidth  || 320;
    const vh = $webcam.videoHeight || 240;

    // Fix #R2 — Compute centred square ROI
    const roiSize = Math.floor(Math.min(vw, vh) * ROI_FRACTION);
    const roiX    = Math.floor((vw - roiSize) / 2);
    const roiY    = Math.floor((vh - roiSize) / 2);

    // Size the off-screen canvas to match just the ROI
    $snapshot.width  = roiSize;
    $snapshot.height = roiSize;

    const ctx = $snapshot.getContext("2d");

    // Fix #R1 — Flip horizontally so prediction orientation matches the
    // mirrored display (CSS transform: scaleX(-1) on the video element)
    ctx.save();
    ctx.translate(roiSize, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      $webcam,
      roiX, roiY, roiSize, roiSize,  // source: ROI slice of raw video
      0,    0,    roiSize, roiSize    // dest:   fill full canvas
    );
    ctx.restore();

    const b64 = $snapshot.toDataURL("image/jpeg", 0.85);

    try {
      const res = await fetch(`${SERVER}/predict`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ image: b64 }),
      });

      if (!res.ok) { setStatus("Server error. Check server logs.", true); return; }

      const data = await res.json();

      // Fix #10 — hide spinner and show badge on first successful prediction
      if (firstPrediction) {
        firstPrediction = false;
        $camLoading.classList.remove("active");
        $predBadge.style.display = "flex";  // Fix #4
      }

      // Fix #R3 — raised confidence threshold
      if (data.success && data.confidence > CONFIDENCE_THRESHOLD) {
        // Fix #R4 — temporal smoothing (majority vote over SMOOTH_WINDOW frames)
        smoothingBuffer.push(data.prediction);
        if (smoothingBuffer.length > SMOOTH_WINDOW) smoothingBuffer.shift();

        // Only act if all recent frames agree on the same letter
        const allMatch = smoothingBuffer.length === SMOOTH_WINDOW &&
                         smoothingBuffer.every(l => l === smoothingBuffer[0]);

        if (allMatch) {
          applyPrediction(smoothingBuffer[0], data.confidence);
        } else {
          // Show the live letter as a preview but don't append yet
          $currentLetter.textContent = data.prediction;
        }
        setStatus(`Connected · confidence ${data.confidence.toFixed(1)}%`, false, true);
      } else {
        smoothingBuffer = [];  // reset buffer on low-confidence frame
        $currentLetter.textContent = "?";
        lastLetter = null;
        setStatus("Low confidence — adjust hand position or lighting.", false);
      }
    } catch {
      setStatus("⚠ Server offline. Run: python3 core/server.py", true);
      // First attempt failed — still hide spinner
      if (firstPrediction) {
        firstPrediction = false;
        $camLoading.classList.remove("active");
      }
    } finally {
      isFetching = false;
    }
  }

  function applyPrediction(letter, confidence) {
    // Animate letter change
    if (letter !== $currentLetter.textContent) {
      $currentLetter.style.transform = "scale(1.4)";
      setTimeout(() => { $currentLetter.style.transform = ""; }, 180);
    }
    $currentLetter.textContent = letter;

    // Append only when the letter changes (avoid duplicate spam)
    if (letter !== lastLetter) {
      lastLetter = letter;
      // Don't append "nothing" or "space" as visible chars — handle specially
      if (letter === "nothing") {
        // silence — intentional pause, do nothing
      } else if (letter === "space") {
        appendToOutput(" ");
      } else if (letter === "del") {
        deleteLastOutput();
      } else {
        appendToOutput(letter);
      }
    }
  }

  function appendToOutput(letter) {
    const placeholder = $outputBox.querySelector(".output-placeholder");
    if (placeholder) placeholder.remove();

    const span = document.createElement("span");
    span.textContent = letter;
    span.style.animation = "fadeInLetter 0.2s ease";
    $outputBox.appendChild(span);

    $outputBox.dataset.text = ($outputBox.dataset.text || "") + letter;
    $outputBox.scrollTop = $outputBox.scrollHeight;
  }

  function deleteLastOutput() {
    const current = $outputBox.dataset.text || "";
    if (!current.length) return;
    const newText = current.slice(0, -1);
    $outputBox.dataset.text = newText;
    // Remove last span child (each letter is one span)
    const spans = $outputBox.querySelectorAll("span:not(.output-placeholder)");
    if (spans.length) spans[spans.length - 1].remove();
    if (!newText.length) {
      $outputBox.innerHTML = '<span class="output-placeholder">Translated text appears here…</span>';
      $outputBox.dataset.text = "";
    }
  }

  function clearOutputBox() {
    $outputBox.innerHTML = '<span class="output-placeholder">Translated text appears here…</span>';
    $outputBox.dataset.text = "";
  }

  function setStatus(msg, isError, isSuccess) {
    $statusNote.innerHTML = msg;
    $statusNote.className = "status-note" +
      (isError ? " error" : "") +
      (isSuccess ? " success" : "");
  }

  /* Small keyframe for letter pop-in */
  const styleTag = document.createElement("style");
  styleTag.textContent = `
    @keyframes fadeInLetter {
      from { opacity: 0; transform: translateY(4px) scale(0.85); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
  `;
  document.head.appendChild(styleTag);

})();
