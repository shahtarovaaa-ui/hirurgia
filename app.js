(function () {
  "use strict";

  const STORAGE_KEY = "petrov_surgery_quiz_v1";
  const QUESTIONS_PER_TEST = 10;
  const PASS_SCORE = 7;
  const PHRASE_OK = "ну красава!";
  const PHRASE_BAD = "блин, попробуй еще раз";
  const IMG_YES = "yes.jpg";
  const IMG_NO = "no.jpg";

  const byId = (id) => document.getElementById(id);

  const screens = {
    home: byId("screen-home"),
    test: byId("screen-test"),
    result: byId("screen-result"),
    errors: byId("screen-errors"),
  };

  let state = loadState();
  let selectedMinutes = 5;

  // Текущая попытка
  let session = null; // { questions, answers, currentIndex, durationSec, remainingSec, timerId, finished }
  let lastResult = null; // { passed, score, total, elapsedSec, timedOut, items }

  // Режим работы над ошибками
  let errQueue = [];
  let errIndex = 0;
  let errSelected = new Set();
  let errChecked = false;

  function loadState() {
    const fallback = { attempts: 0, passed: 0, wrongIds: [] };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        attempts: Number(parsed.attempts) || 0,
        passed: Number(parsed.passed) || 0,
        wrongIds: Array.isArray(parsed.wrongIds)
          ? parsed.wrongIds.filter((id) => QUESTIONS.some((q) => q.id === id))
          : [],
      };
    } catch (_) {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // игнорируем ошибки переполнения или приватного режима
    }
  }

  function showScreen(name) {
    Object.values(screens).forEach((el) => el.classList.remove("active"));
    screens[name].classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }

  function isExactMatch(selectedSet, correctArr) {
    if (selectedSet.size !== correctArr.length) return false;
    return correctArr.every((key) => selectedSet.has(key));
  }

  function renderHome() {
    byId("total-db-count").textContent = QUESTIONS.length;
    byId("stat-attempts").textContent = state.attempts;
    byId("stat-passed").textContent = state.passed;
    byId("stat-errors").textContent = state.wrongIds.length;
    byId("errors-pill").textContent = state.wrongIds.length;
    byId("btn-errors").disabled = state.wrongIds.length === 0;
  }

  // ===== ТЕСТ =====
  function startTest() {
    stopTimer();
    const picked = shuffle(QUESTIONS).slice(0, Math.min(QUESTIONS_PER_TEST, QUESTIONS.length));
    const durationSec = selectedMinutes * 60;

    session = {
      questions: picked,
      answers: picked.map(() => new Set()),
      currentIndex: 0,
      durationSec,
      remainingSec: durationSec,
      timerId: null,
      finished: false,
    };

    showScreen("test");
    renderTestView();
    startTimer();
  }

  function startTimer() {
    updateTimerDisplay();
    session.timerId = setInterval(() => {
      if (!session || session.finished) {
        stopTimer();
        return;
      }
      session.remainingSec -= 1;
      updateTimerDisplay();
      if (session.remainingSec <= 0) {
        stopTimer();
        finishTest(true);
      }
    }, 1000);
  }

  function stopTimer() {
    if (session && session.timerId !== null) {
      clearInterval(session.timerId);
      session.timerId = null;
    }
  }

  function updateTimerDisplay() {
    const el = byId("test-timer");
    el.textContent = formatTime(session.remainingSec);
    if (session.remainingSec <= 60) {
      el.classList.add("warning");
    } else {
      el.classList.remove("warning");
    }
  }

  function renderTestView() {
    const idx = session.currentIndex;
    const total = session.questions.length;
    const question = session.questions[idx];
    const selected = session.answers[idx];
    const isMulti = question.correct.length > 1;

    byId("test-progress-text").textContent = "Вопрос " + (idx + 1) + " из " + total;

    const answeredCount = session.answers.filter((set) => set.size > 0).length;
    byId("test-progress-bar").style.width = ((answeredCount / total) * 100) + "%";

    // Точки навигации — строго нейтральные, без подсказок о правильности
    const dotsEl = byId("test-dots");
    dotsEl.innerHTML = "";
    session.questions.forEach((_, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dot-btn";
      if (session.answers[i].size > 0) btn.classList.add("answered");
      if (i === idx) btn.classList.add("current");
      btn.textContent = String(i + 1);
      btn.setAttribute("aria-label", "Перейти к вопросу " + (i + 1));
      btn.addEventListener("click", () => {
        session.currentIndex = i;
        renderTestView();
      });
      dotsEl.appendChild(btn);
    });

    byId("test-q-source").textContent = "Глава " + question.chapter + ", №" + question.number;
    byId("test-q-type").textContent = isMulti ? "Несколько ответов" : "Один ответ";
    byId("test-q-text").textContent = question.text;

    const optionsEl = byId("test-options");
    optionsEl.innerHTML = "";
    question.options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-item";
      if (selected.has(opt.key)) btn.classList.add("selected");

      const marker = document.createElement("span");
      marker.className = "option-marker" + (isMulti ? "" : " radio");
      marker.textContent = selected.has(opt.key) ? "✓" : "";

      const content = document.createElement("span");
      const keySpan = document.createElement("span");
      keySpan.className = "option-key";
      keySpan.textContent = opt.key + ".";
      content.appendChild(keySpan);
      content.appendChild(document.createTextNode(" " + opt.text));

      btn.appendChild(marker);
      btn.appendChild(content);

      btn.addEventListener("click", () => {
        if (isMulti) {
          if (selected.has(opt.key)) {
            selected.delete(opt.key);
          } else {
            selected.add(opt.key);
          }
        } else {
          selected.clear();
          selected.add(opt.key);
        }
        renderTestView();
      });

      optionsEl.appendChild(btn);
    });

    byId("btn-prev").disabled = idx === 0;
    const nextBtn = byId("btn-next");
    nextBtn.textContent = idx === total - 1 ? "Завершить тест" : "Далее";
  }

  function finishTest(timedOut) {
    if (!session || session.finished) return;

    if (!timedOut) {
      const unanswered = session.answers.filter((set) => set.size === 0).length;
      if (unanswered > 0) {
        const msg = unanswered === 1
          ? "Остался 1 вопрос без ответа. Завершить тест сейчас?"
          : "Осталось вопросов без ответа: " + unanswered + ". Завершить тест сейчас?";
        if (!confirm(msg)) return;
      }
    }

    stopTimer();
    session.finished = true;

    const elapsedSec = Math.min(session.durationSec, session.durationSec - Math.max(0, session.remainingSec));
    const wrongSet = new Set(state.wrongIds);
    let score = 0;

    const items = session.questions.map((question, i) => {
      const userSet = session.answers[i];
      const ok = isExactMatch(userSet, question.correct);
      if (ok) {
        score += 1;
        wrongSet.delete(question.id);
      } else {
        wrongSet.add(question.id);
      }
      return {
        question,
        userKeys: Array.from(userSet),
        ok,
      };
    });

    const total = session.questions.length;
    const passed = score >= PASS_SCORE;

    state.attempts += 1;
    if (passed) state.passed += 1;
    state.wrongIds = Array.from(wrongSet);
    saveState();
    renderHome();

    lastResult = { passed, score, total, elapsedSec, timedOut, items };
    renderResultScreen();
    showScreen("result");
    openResultModal();
  }

  function openResultModal() {
    if (!lastResult) return;
    const imgEl = byId("modal-img");
    const imgWrap = byId("modal-img-wrap");
    const badgeEl = byId("modal-badge");
    const phraseEl = byId("modal-phrase");
    const subEl = byId("modal-sub");
    const timeoutEl = byId("modal-timeout");

    imgWrap.classList.remove("hidden");
    imgEl.style.display = "block";
    imgEl.onerror = () => {
      imgEl.style.display = "none";
      imgWrap.classList.add("hidden");
    };
    imgEl.src = lastResult.passed ? IMG_YES : IMG_NO;
    imgEl.alt = lastResult.passed ? "Зачёт" : "Незачёт";

    badgeEl.textContent = lastResult.passed ? "Зачёт" : "Незачёт";
    badgeEl.className = "result-badge " + (lastResult.passed ? "ok" : "bad");
    phraseEl.textContent = lastResult.passed ? PHRASE_OK : PHRASE_BAD;

    const baseLine = lastResult.score + " из " + lastResult.total + " · время " + formatTime(lastResult.elapsedSec);
    subEl.textContent = lastResult.passed ? baseLine : baseLine + " (нужно минимум " + PASS_SCORE + ")";

    if (lastResult.timedOut) {
      timeoutEl.classList.remove("hidden");
    } else {
      timeoutEl.classList.add("hidden");
    }

    byId("result-modal").classList.remove("hidden");
  }

  function closeResultModal() {
    byId("result-modal").classList.add("hidden");
  }

  function renderResultScreen() {
    const r = lastResult;
    const badge = byId("result-status-badge");
    badge.textContent = r.passed ? "Зачёт" : "Незачёт";
    badge.className = "result-badge " + (r.passed ? "ok" : "bad");

    byId("result-phrase").textContent = r.passed ? PHRASE_OK : PHRASE_BAD;
    const extra = r.passed ? "" : " (нужно минимум " + PASS_SCORE + ")";
    byId("result-score-line").textContent =
      r.score + " из " + r.total + extra + " · время " + formatTime(r.elapsedSec);

    const errBtn = byId("btn-result-errors");
    if (state.wrongIds.length > 0) {
      errBtn.classList.remove("hidden");
      errBtn.textContent = "Повторить ошибки (" + state.wrongIds.length + ")";
    } else {
      errBtn.classList.add("hidden");
    }

    const listEl = byId("breakdown-list");
    listEl.innerHTML = "";

    r.items.forEach((item, idx) => {
      const q = item.question;
      const userSet = new Set(item.userKeys);
      const corrSet = new Set(q.correct);

      const card = document.createElement("div");
      card.className = "card breakdown-card";

      const header = document.createElement("div");
      header.className = "breakdown-header";

      const meta = document.createElement("span");
      meta.className = "meta-badge";
      meta.textContent = (idx + 1) + ". Глава " + q.chapter + ", №" + q.number;

      const status = document.createElement("span");
      status.className = "breakdown-status " + (item.ok ? "ok" : "bad");
      status.textContent = item.ok ? PHRASE_OK : PHRASE_BAD;

      header.appendChild(meta);
      header.appendChild(status);
      card.appendChild(header);

      const qText = document.createElement("p");
      qText.className = "breakdown-q";
      qText.textContent = q.text;
      card.appendChild(qText);

      const optsWrap = document.createElement("div");
      optsWrap.className = "breakdown-options";

      q.options.forEach((opt) => {
        const div = document.createElement("div");
        div.className = "breakdown-opt";
        const isRight = corrSet.has(opt.key);
        const isPicked = userSet.has(opt.key);

        let suffix = "";
        if (isRight && isPicked) {
          div.classList.add("ok");
          suffix = " — твой верный ответ";
        } else if (isRight && !isPicked) {
          div.classList.add("ok");
          suffix = " — правильный ответ";
        } else if (!isRight && isPicked) {
          div.classList.add("bad");
          suffix = " — твой выбор";
        }

        const keyEl = document.createElement("strong");
        keyEl.textContent = opt.key + ". ";
        div.appendChild(keyEl);
        div.appendChild(document.createTextNode(opt.text + suffix));
        optsWrap.appendChild(div);
      });

      card.appendChild(optsWrap);

      if (q.note) {
        const note = document.createElement("div");
        note.className = "note-box";
        note.textContent = q.note;
        card.appendChild(note);
      }

      listEl.appendChild(card);
    });
  }

  // ===== РАБОТА НАД ОШИБКАМИ =====
  function startErrorsMode() {
    errQueue = shuffle(state.wrongIds);
    errIndex = 0;
    errSelected = new Set();
    errChecked = false;
    showScreen("errors");
    renderErrorView();
  }

  function renderErrorView() {
    byId("errors-remaining").textContent = "Осталось: " + state.wrongIds.length;

    const activeWrap = byId("error-active-wrap");
    const emptyWrap = byId("error-empty-wrap");

    if (errQueue.length === 0 || state.wrongIds.length === 0) {
      activeWrap.classList.add("hidden");
      emptyWrap.classList.remove("hidden");
      const emptyImg = emptyWrap.querySelector("img");
      if (emptyImg) {
        emptyImg.style.display = "block";
        emptyImg.onerror = () => { emptyImg.style.display = "none"; };
        emptyImg.src = IMG_YES;
      }
      return;
    }

    if (errIndex >= errQueue.length) {
      errQueue = shuffle(state.wrongIds);
      errIndex = 0;
    }

    activeWrap.classList.remove("hidden");
    emptyWrap.classList.add("hidden");

    const q = QUESTIONS.find((item) => item.id === errQueue[errIndex]);
    if (!q) {
      errQueue.splice(errIndex, 1);
      renderErrorView();
      return;
    }

    const isMulti = q.correct.length > 1;
    const corrSet = new Set(q.correct);

    byId("err-q-source").textContent = "Глава " + q.chapter + ", №" + q.number;
    byId("err-q-type").textContent = isMulti ? "Несколько ответов" : "Один ответ";
    byId("err-q-text").textContent = q.text;

    const optionsEl = byId("err-options");
    optionsEl.innerHTML = "";

    q.options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-item";

      const isPicked = errSelected.has(opt.key);
      const isRight = corrSet.has(opt.key);

      if (errChecked) {
        btn.classList.add("locked");
        if (isRight) {
          btn.classList.add("correct");
        } else if (isPicked) {
          btn.classList.add("wrong");
        }
      } else if (isPicked) {
        btn.classList.add("selected");
      }

      const marker = document.createElement("span");
      marker.className = "option-marker" + (isMulti ? "" : " radio");
      if (errChecked) {
        if (isRight) marker.textContent = "✓";
        else if (isPicked) marker.textContent = "✗";
      } else if (isPicked) {
        marker.textContent = "✓";
      }

      const content = document.createElement("span");
      const keySpan = document.createElement("span");
      keySpan.className = "option-key";
      keySpan.textContent = opt.key + ".";
      content.appendChild(keySpan);
      content.appendChild(document.createTextNode(" " + opt.text));

      btn.appendChild(marker);
      btn.appendChild(content);

      if (errChecked) {
        if (isRight) {
          const tag = document.createElement("span");
          tag.className = "option-tag";
          tag.textContent = "Верно";
          btn.appendChild(tag);
        } else if (isPicked) {
          const tag = document.createElement("span");
          tag.className = "option-tag";
          tag.textContent = "Ошибка";
          btn.appendChild(tag);
        }
      }

      btn.addEventListener("click", () => {
        if (errChecked) return;
        if (isMulti) {
          if (errSelected.has(opt.key)) errSelected.delete(opt.key);
          else errSelected.add(opt.key);
        } else {
          errSelected.clear();
          errSelected.add(opt.key);
        }
        renderErrorView();
      });

      optionsEl.appendChild(btn);
    });

    const fb = byId("err-feedback");
    const noteEl = byId("err-note");
    const checkBtn = byId("btn-err-check");
    const nextBtn = byId("btn-err-next");

    if (errChecked) {
      const ok = isExactMatch(errSelected, q.correct);
      fb.className = "feedback-box " + (ok ? "ok" : "bad");
      fb.textContent = ok
        ? PHRASE_OK + " Вопрос убран из списка ошибок."
        : PHRASE_BAD + " Верный ответ: " + q.correct.join(", ") + ".";
      if (q.note) {
        noteEl.classList.remove("hidden");
        noteEl.textContent = q.note;
      } else {
        noteEl.classList.add("hidden");
      }
      checkBtn.classList.add("hidden");
      nextBtn.classList.remove("hidden");
    } else {
      fb.className = "feedback-box hidden";
      noteEl.classList.add("hidden");
      checkBtn.classList.remove("hidden");
      checkBtn.disabled = errSelected.size === 0;
      nextBtn.classList.add("hidden");
    }
  }

  function checkErrorQuestion() {
    if (errChecked || errSelected.size === 0) return;
    const q = QUESTIONS.find((item) => item.id === errQueue[errIndex]);
    if (!q) return;

    errChecked = true;
    const ok = isExactMatch(errSelected, q.correct);
    if (ok) {
      state.wrongIds = state.wrongIds.filter((id) => id !== q.id);
      saveState();
      renderHome();
    }
    renderErrorView();
  }

  function nextErrorQuestion() {
    errIndex += 1;
    errSelected = new Set();
    errChecked = false;
    renderErrorView();
  }

  // ===== СОБЫТИЯ =====
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedMinutes = Number(btn.dataset.minutes);
      document.querySelectorAll(".mode-btn").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
    });
  });

  byId("btn-start").addEventListener("click", startTest);
  byId("btn-errors").addEventListener("click", startErrorsMode);
  byId("btn-reset").addEventListener("click", () => {
    if (!confirm("Сбросить статистику и список ошибок?")) return;
    state = { attempts: 0, passed: 0, wrongIds: [] };
    saveState();
    renderHome();
  });

  byId("btn-prev").addEventListener("click", () => {
    if (session && session.currentIndex > 0) {
      session.currentIndex -= 1;
      renderTestView();
    }
  });

  byId("btn-next").addEventListener("click", () => {
    if (!session) return;
    if (session.currentIndex === session.questions.length - 1) {
      finishTest(false);
    } else {
      session.currentIndex += 1;
      renderTestView();
    }
  });

  byId("btn-finish-now").addEventListener("click", () => finishTest(false));

  byId("btn-exit-test").addEventListener("click", () => {
    if (!confirm("Выйти из теста? Текущая попытка не сохранится.")) return;
    stopTimer();
    session = null;
    renderHome();
    showScreen("home");
  });

  byId("btn-close-modal").addEventListener("click", closeResultModal);
  byId("result-modal").addEventListener("click", (e) => {
    if (e.target === byId("result-modal")) closeResultModal();
  });

  byId("btn-show-modal").addEventListener("click", openResultModal);
  byId("btn-retry-test").addEventListener("click", startTest);
  byId("btn-result-errors").addEventListener("click", startErrorsMode);
  byId("btn-result-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });

  byId("btn-err-check").addEventListener("click", checkErrorQuestion);
  byId("btn-err-next").addEventListener("click", nextErrorQuestion);
  byId("btn-errors-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });
  byId("btn-err-empty-start").addEventListener("click", startTest);
  byId("btn-err-empty-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !byId("result-modal").classList.contains("hidden")) {
      closeResultModal();
    }
  });

  renderHome();
})();
