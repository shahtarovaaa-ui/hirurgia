(function () {
  "use strict";

  const STORAGE_KEY = "petrov_surgery_quiz_v1";
  const QUESTIONS_PER_TEST = 10;
  const PASS_SCORE = 7;
  const REQUIRED_STREAK = 2; // 1 раз правильно + ещё 1 раз для закрепления
  const PHRASE_OK = "ну красава!";
  const PHRASE_BAD = "блин, попробуй еще раз";
  const IMG_YES = "yes.jpg";
  const IMG_NO = "no.jpg";

  const byId = (id) => document.getElementById(id);

  const screens = {
    home: byId("screen-home"),
    topic: byId("screen-topic"),
    test: byId("screen-test"),
    result: byId("screen-result"),
    errors: byId("screen-errors"),
  };

  const questionMap = new Map(QUESTIONS.map((q) => [q.id, q]));
  const topicQuestionsMap = new Map();
  TOPICS.forEach((t) => {
    topicQuestionsMap.set(
      t.chapter,
      QUESTIONS.filter((q) => q.chapter === t.chapter)
    );
  });

  const allChapters = TOPICS.map((t) => t.chapter);

  let state = loadState();
  let selectedMinutes = 5;

  // Итоговый тест
  let session = null;
  let lastResult = null;

  // Режим темы (повтор до усвоения)
  let currentTopicChapter = null;
  let topicSelected = new Set();
  let topicChecked = null;
  let topicHintOpen = false;
  let lastTopicFinish = null;

  // Работа над ошибками
  let errQueue = [];
  let errIndex = 0;
  let errSelected = new Set();
  let errChecked = false;
  let errHintOpen = false;

  function loadState() {
    const fallback = {
      attempts: 0,
      passed: 0,
      wrongIds: [],
      topicCompleted: {},
      activeTopics: {},
      selectedFinalChapters: allChapters.slice(),
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const validWrong = Array.isArray(parsed.wrongIds)
        ? Array.from(new Set(parsed.wrongIds.filter((id) => questionMap.has(id))))
        : [];
      const topicCompleted =
        parsed.topicCompleted && typeof parsed.topicCompleted === "object"
          ? parsed.topicCompleted
          : {};
      const activeTopics = {};
      if (parsed.activeTopics && typeof parsed.activeTopics === "object") {
        Object.keys(parsed.activeTopics).forEach((chStr) => {
          const ch = Number(chStr);
          const tqs = topicQuestionsMap.get(ch);
          const rawSess = parsed.activeTopics[chStr];
          if (!tqs || !rawSess || !Array.isArray(rawSess.queue) || !rawSess.remaining) return;
          const remaining = {};
          let hasValid = false;
          tqs.forEach((q) => {
            const val = Number(rawSess.remaining[q.id]);
            if (val === 0 || val === 1 || val === 2) remaining[q.id] = val;
            else remaining[q.id] = REQUIRED_STREAK;
            if (remaining[q.id] > 0) hasValid = true;
          });
          const queue = rawSess.queue.filter((id) => questionMap.has(id) && remaining[id] > 0);
          const inQueue = new Set(queue);
          tqs.forEach((q) => {
            if (remaining[q.id] > 0 && !inQueue.has(q.id)) queue.push(q.id);
          });
          if (hasValid && queue.length > 0) {
            activeTopics[ch] = {
              queue,
              remaining,
              answeredTotal: Number(rawSess.answeredTotal) || 0,
              mistakesCount: Number(rawSess.mistakesCount) || 0,
            };
          }
        });
      }
      const selectedFinalChapters = Array.isArray(parsed.selectedFinalChapters)
        ? Array.from(
            new Set(
              parsed.selectedFinalChapters
                .map(Number)
                .filter((ch) => topicQuestionsMap.has(ch))
            )
          )
        : allChapters.slice();
      return {
        attempts: Number(parsed.attempts) || 0,
        passed: Number(parsed.passed) || 0,
        wrongIds: validWrong,
        topicCompleted,
        activeTopics,
        selectedFinalChapters,
      };
    } catch (_) {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // игнорируем ошибки приватного режима или переполнения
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

  function insertShuffledAwayFromFront(queue, id) {
    if (queue.length === 0) {
      queue.push(id);
      return;
    }
    if (queue.length === 1) {
      queue.splice(1, 0, id);
      return;
    }
    const minPos = Math.min(2, queue.length);
    const pos = minPos + Math.floor(Math.random() * (queue.length - minPos + 1));
    queue.splice(pos, 0, id);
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

  function pluralQuestions(n) {
    const mod100 = n % 100;
    const mod10 = n % 10;
    if (mod100 >= 11 && mod100 <= 14) return n + " вопросов";
    if (mod10 === 1) return n + " вопрос";
    if (mod10 >= 2 && mod10 <= 4) return n + " вопроса";
    return n + " вопросов";
  }

  function getImageLabel(q) {
    if (q.imageLabel) return q.imageLabel;
    if (q.image === "bl1.jpg") return "Схема с цоликлонами (bl1.jpg)";
    if (q.image === "bl2.jpg") return "Схема перекрёстного метода (bl2.jpg)";
    return "Схема (" + q.image + ")";
  }

  function setupZoomableImage(imgEl, captionEl, boxEl, q) {
    if (!q || !q.image) {
      boxEl.classList.add("hidden");
      return;
    }
    boxEl.classList.remove("hidden");
    imgEl.style.display = "block";
    imgEl.onerror = () => {
      imgEl.style.display = "none";
      captionEl.textContent = "Файл " + q.image + " не найден — загрузи его в корень репозитория.";
    };
    imgEl.src = q.image;
    imgEl.alt = getImageLabel(q);
    captionEl.textContent = getImageLabel(q) + " · нажми, чтобы увеличить";
    imgEl.onclick = () => openZoomModal(q.image, getImageLabel(q));
  }

  function openZoomModal(src, caption) {
    const img = byId("zoom-img");
    img.src = src;
    img.alt = caption || "";
    byId("zoom-caption").textContent = caption || "";
    byId("zoom-modal").classList.remove("hidden");
  }

  function closeZoomModal() {
    byId("zoom-modal").classList.add("hidden");
  }

  function countMastered(sess, tqs) {
    let mastered = 0;
    let stepsLeft = 0;
    tqs.forEach((q) => {
      const r = sess.remaining[q.id];
      if (r === 0) mastered += 1;
      stepsLeft += r;
    });
    return { mastered, stepsLeft };
  }

  function getFinalTestPool() {
    const selectedSet = new Set(state.selectedFinalChapters);
    return QUESTIONS.filter((q) => selectedSet.has(q.chapter));
  }

  function getFinalScopeLabel(chaptersArr) {
    const selectedSet = new Set(chaptersArr);
    const nums = [];
    TOPICS.forEach((t, idx) => {
      if (selectedSet.has(t.chapter)) nums.push(idx + 1);
    });
    if (nums.length === 0) return "темы не выбраны";
    if (nums.length === TOPICS.length) return "все темы (" + TOPICS.length + ")";
    return (nums.length === 1 ? "тема " : "темы ") + nums.join(", ");
  }

  // ===== ГЛАВНЫЙ ЭКРАН =====
  function renderHome() {
    byId("stat-attempts").textContent = state.attempts;
    byId("stat-passed").textContent = state.passed;
    byId("stat-errors").textContent = state.wrongIds.length;
    byId("errors-pill").textContent = state.wrongIds.length;
    byId("btn-errors").disabled = state.wrongIds.length === 0;
    byId("total-db-badge").textContent = pluralQuestions(QUESTIONS.length);

    const listEl = byId("topics-list");
    listEl.innerHTML = "";

    TOPICS.forEach((topic, idx) => {
      const tqs = topicQuestionsMap.get(topic.chapter) || [];
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "topic-row-btn";

      const num = document.createElement("span");
      num.className = "topic-num";
      num.textContent = String(idx + 1);

      const info = document.createElement("div");
      info.className = "topic-info";

      const titleEl = document.createElement("div");
      titleEl.className = "topic-title";
      titleEl.textContent = topic.title;

      const metaEl = document.createElement("div");
      metaEl.className = "topic-meta";
      metaEl.textContent = topic.subtitle + " · " + pluralQuestions(tqs.length);

      info.appendChild(titleEl);
      info.appendChild(metaEl);

      btn.appendChild(num);
      btn.appendChild(info);

      const active = state.activeTopics[topic.chapter];
      const completedCount = Number(state.topicCompleted[topic.chapter]) || 0;
      if (active) {
        const { mastered } = countMastered(active, tqs);
        const badge = document.createElement("span");
        badge.className = "topic-status progress";
        badge.textContent = mastered + "/" + tqs.length;
        btn.appendChild(badge);
      } else if (completedCount > 0) {
        const badge = document.createElement("span");
        badge.className = "topic-status done";
        badge.textContent = completedCount > 1 ? "Пройдено ×" + completedCount : "Пройдено";
        btn.appendChild(badge);
      }

      const arrow = document.createElement("span");
      arrow.className = "topic-arrow";
      arrow.textContent = "›";
      btn.appendChild(arrow);

      btn.addEventListener("click", () => openTopic(topic.chapter));
      li.appendChild(btn);
      listEl.appendChild(li);
    });

    // Финальный пункт списка — генератор итогового теста
    const finalLi = document.createElement("li");
    finalLi.className = "final-exam-row";

    const head = document.createElement("div");
    head.className = "final-exam-head";

    const finalNum = document.createElement("span");
    finalNum.className = "topic-num";
    finalNum.textContent = String(TOPICS.length + 1);

    const finalInfo = document.createElement("div");
    finalInfo.className = "topic-info";

    const finalTitle = document.createElement("div");
    finalTitle.className = "topic-title";
    finalTitle.textContent = "Итоговый тест";

    const finalMeta = document.createElement("div");
    finalMeta.className = "topic-meta";

    finalInfo.appendChild(finalTitle);
    finalInfo.appendChild(finalMeta);
    head.appendChild(finalNum);
    head.appendChild(finalInfo);

    // Выбор тем для итогового теста
    const picker = document.createElement("div");
    picker.className = "final-topics-picker";

    const pickerTop = document.createElement("div");
    pickerTop.className = "final-topics-top";

    const pickerLabel = document.createElement("span");
    pickerLabel.className = "final-topics-label";
    pickerLabel.textContent = "Какие темы включить:";

    const pickerActions = document.createElement("div");
    pickerActions.className = "final-topics-actions";

    const btnAll = document.createElement("button");
    btnAll.type = "button";
    btnAll.className = "final-mini-btn";
    btnAll.textContent = "Выбрать все";

    const btnNone = document.createElement("button");
    btnNone.type = "button";
    btnNone.className = "final-mini-btn";
    btnNone.textContent = "Снять все";

    pickerActions.appendChild(btnAll);
    pickerActions.appendChild(btnNone);
    pickerTop.appendChild(pickerLabel);
    pickerTop.appendChild(pickerActions);

    const grid = document.createElement("div");
    grid.className = "final-topics-grid";

    const chipButtons = [];

    function updateFinalPickerUI() {
      const selectedSet = new Set(state.selectedFinalChapters);
      const poolSize = getFinalTestPool().length;
      const scopeText = getFinalScopeLabel(state.selectedFinalChapters);
      const countInTest = Math.min(QUESTIONS_PER_TEST, poolSize);
      const passNeeded = Math.min(PASS_SCORE, countInTest);

      if (poolSize === 0) {
        finalMeta.textContent = "Отметь хотя бы одну тему ниже, чтобы запустить итоговый тест.";
        startBtn.disabled = true;
        startBtn.textContent = "Выбери хотя бы одну тему";
      } else {
        finalMeta.textContent =
          countInTest +
          " случайных из " +
          pluralQuestions(poolSize) +
          " (" +
          scopeText +
          "). Зачёт от " +
          passNeeded +
          ". Проверка в конце.";
        startBtn.disabled = false;
        startBtn.textContent = "Начать итоговый тест";
      }

      btnAll.disabled = selectedSet.size === TOPICS.length;
      btnNone.disabled = selectedSet.size === 0;

      chipButtons.forEach(({ btn, mark, chapter }) => {
        const active = selectedSet.has(chapter);
        btn.classList.toggle("selected", active);
        btn.setAttribute("aria-pressed", String(active));
        mark.textContent = active ? "✓" : "";
      });
    }

    TOPICS.forEach((topic, idx) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "final-topic-chip";
      chip.title = topic.title;

      const mark = document.createElement("span");
      mark.className = "chip-mark";

      const text = document.createElement("span");
      text.className = "chip-text";
      text.textContent = idx + 1 + ". " + topic.title;

      chip.appendChild(mark);
      chip.appendChild(text);

      chip.addEventListener("click", () => {
        const set = new Set(state.selectedFinalChapters);
        if (set.has(topic.chapter)) set.delete(topic.chapter);
        else set.add(topic.chapter);
        state.selectedFinalChapters = allChapters.filter((ch) => set.has(ch));
        saveState();
        updateFinalPickerUI();
      });

      chipButtons.push({ btn: chip, mark, chapter: topic.chapter });
      grid.appendChild(chip);
    });

    btnAll.addEventListener("click", () => {
      state.selectedFinalChapters = allChapters.slice();
      saveState();
      updateFinalPickerUI();
    });

    btnNone.addEventListener("click", () => {
      state.selectedFinalChapters = [];
      saveState();
      updateFinalPickerUI();
    });

    picker.appendChild(pickerTop);
    picker.appendChild(grid);

    const controls = document.createElement("div");
    controls.className = "final-exam-controls";

    const toggle = document.createElement("div");
    toggle.className = "mode-toggle";
    toggle.setAttribute("role", "radiogroup");
    toggle.setAttribute("aria-label", "Время на итоговый тест");

    [5, 10].forEach((min) => {
      const mBtn = document.createElement("button");
      mBtn.type = "button";
      mBtn.className = "mode-btn" + (selectedMinutes === min ? " active" : "");
      mBtn.setAttribute("aria-pressed", String(selectedMinutes === min));
      mBtn.textContent = min + " минут";
      mBtn.addEventListener("click", () => {
        selectedMinutes = min;
        toggle.querySelectorAll(".mode-btn").forEach((b) => {
          const active = b === mBtn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-pressed", String(active));
        });
      });
      toggle.appendChild(mBtn);
    });

    const startBtn = document.createElement("button");
    startBtn.type = "button";
    startBtn.className = "btn btn-primary final-start-btn";
    startBtn.addEventListener("click", startFinalTest);

    controls.appendChild(toggle);
    controls.appendChild(startBtn);
    finalLi.appendChild(head);
    finalLi.appendChild(picker);
    finalLi.appendChild(controls);
    listEl.appendChild(finalLi);

    updateFinalPickerUI();
  }

  // ===== РЕЖИМ ТЕМЫ (ПОВТОР ДО УСВОЕНИЯ) =====
  function createTopicSession(chapter) {
    const tqs = topicQuestionsMap.get(chapter) || [];
    const remaining = {};
    tqs.forEach((q) => {
      remaining[q.id] = REQUIRED_STREAK;
    });
    return {
      queue: shuffle(tqs.map((q) => q.id)),
      remaining,
      answeredTotal: 0,
      mistakesCount: 0,
    };
  }

  function openTopic(chapter, forceRestart) {
    currentTopicChapter = chapter;
    lastTopicFinish = null;
    if (forceRestart || !state.activeTopics[chapter]) {
      state.activeTopics[chapter] = createTopicSession(chapter);
      saveState();
    }
    topicSelected = new Set();
    topicChecked = null;
    topicHintOpen = false;
    showScreen("topic");
    renderTopicView();
  }

  function renderTopicView() {
    const topic = TOPICS.find((t) => t.chapter === currentTopicChapter);
    if (!topic) {
      showScreen("home");
      return;
    }
    const tqs = topicQuestionsMap.get(currentTopicChapter) || [];
    const totalQ = tqs.length;

    byId("topic-screen-title").textContent = topic.title;

    const activeWrap = byId("topic-active-wrap");
    const doneWrap = byId("topic-done-wrap");

    if (lastTopicFinish && lastTopicFinish.chapter === currentTopicChapter && !topicChecked) {
      activeWrap.classList.add("hidden");
      doneWrap.classList.remove("hidden");
      byId("topic-mastered-text").textContent = "Усвоено: " + totalQ + " из " + totalQ;
      byId("topic-progress-bar").style.width = "100%";
      byId("topic-steps-left").textContent = "Осталось ответов: 0";
      byId("topic-mistakes-count").textContent = "Ошибок в попытке: " + lastTopicFinish.mistakesCount;

      const doneImg = byId("topic-done-img");
      doneImg.style.display = "block";
      doneImg.onerror = () => {
        doneImg.style.display = "none";
      };
      doneImg.src = IMG_YES;

      byId("topic-done-summary").textContent =
        "Всего ответов дано: " +
        lastTopicFinish.answeredTotal +
        " · ошибок допущено: " +
        lastTopicFinish.mistakesCount +
        ". Все " +
        pluralQuestions(totalQ) +
        " усвоены.";

      const tIdx = TOPICS.findIndex((t) => t.chapter === currentTopicChapter);
      const nextBtn = byId("btn-topic-next-chapter");
      if (tIdx >= 0 && tIdx < TOPICS.length - 1) {
        nextBtn.textContent = "Следующая тема: " + TOPICS[tIdx + 1].title;
      } else {
        nextBtn.textContent = "Перейти к итоговому тесту";
      }
      return;
    }

    const sess = state.activeTopics[currentTopicChapter];
    const hasPendingDone =
      topicChecked && lastTopicFinish && lastTopicFinish.chapter === currentTopicChapter;

    if (!hasPendingDone && (!sess || sess.queue.length === 0)) {
      openTopic(currentTopicChapter, true);
      return;
    }

    activeWrap.classList.remove("hidden");
    doneWrap.classList.add("hidden");

    const statsObj = hasPendingDone
      ? { mastered: totalQ, stepsLeft: 0, mistakes: lastTopicFinish.mistakesCount }
      : (() => {
          const c = countMastered(sess, tqs);
          return { mastered: c.mastered, stepsLeft: c.stepsLeft, mistakes: sess.mistakesCount };
        })();

    const totalSteps = totalQ * REQUIRED_STREAK;
    const completedSteps = Math.max(0, totalSteps - statsObj.stepsLeft);

    byId("topic-mastered-text").textContent = "Усвоено: " + statsObj.mastered + " из " + totalQ;
    byId("topic-progress-bar").style.width =
      totalSteps > 0 ? (completedSteps / totalSteps) * 100 + "%" : "0%";
    byId("topic-steps-left").textContent = "Осталось ответов: " + statsObj.stepsLeft;
    byId("topic-mistakes-count").textContent = "Ошибок в попытке: " + statsObj.mistakes;

    const q = topicChecked ? topicChecked.question : questionMap.get(sess.queue[0]);
    if (!q) {
      sess.queue.shift();
      saveState();
      renderTopicView();
      return;
    }

    const isMulti = q.correct.length > 1;
    const corrSet = new Set(q.correct);
    const remBefore = topicChecked ? topicChecked.remBefore : sess.remaining[q.id];

    byId("topic-q-source").textContent =
      q.chapter === 17 ? "Схема, №" + q.number : "Глава " + q.chapter + ", №" + q.number;
    byId("topic-q-type").textContent = isMulti ? "Несколько ответов" : "Один ответ";

    const stageBadge = byId("topic-q-stage");
    if (remBefore === 1) {
      stageBadge.textContent = "Повтор для закрепления";
      stageBadge.className = "meta-badge meta-stage confirm";
    } else {
      stageBadge.textContent = "Нужен верный ответ + повтор";
      stageBadge.className = "meta-badge meta-stage";
    }

    byId("topic-q-text").textContent = q.text;

    const hintWrap = byId("topic-hint-wrap");
    const hintBtn = byId("btn-topic-hint");
    const hintBox = byId("topic-hint-img-box");
    const hintImg = byId("topic-hint-img");
    const hintCap = byId("topic-hint-caption");
    if (q.image && !topicChecked) {
      hintWrap.classList.remove("hidden");
      hintBtn.textContent = topicHintOpen
        ? "Скрыть схему-подсказку"
        : "Показать схему-подсказку (" + q.image + ")";
      if (topicHintOpen) setupZoomableImage(hintImg, hintCap, hintBox, q);
      else hintBox.classList.add("hidden");
    } else {
      hintWrap.classList.add("hidden");
      hintBox.classList.add("hidden");
    }

    const optionsEl = byId("topic-options");
    optionsEl.innerHTML = "";
    const pickedSet = topicChecked ? new Set(topicChecked.userKeys) : topicSelected;

    q.options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-item";

      const isPicked = pickedSet.has(opt.key);
      const isRight = corrSet.has(opt.key);

      if (topicChecked) {
        btn.classList.add("locked");
        if (isRight) btn.classList.add("correct");
        else if (isPicked) btn.classList.add("wrong");
      } else if (isPicked) {
        btn.classList.add("selected");
      }

      const marker = document.createElement("span");
      marker.className = "option-marker" + (isMulti ? "" : " radio");
      if (topicChecked) {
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

      if (topicChecked) {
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
        if (topicChecked) return;
        if (isMulti) {
          if (topicSelected.has(opt.key)) topicSelected.delete(opt.key);
          else topicSelected.add(opt.key);
        } else {
          topicSelected.clear();
          topicSelected.add(opt.key);
        }
        renderTopicView();
      });

      optionsEl.appendChild(btn);
    });

    const fb = byId("topic-feedback");
    const noteEl = byId("topic-note");
    const ansImgBox = byId("topic-answer-img-box");
    const ansImg = byId("topic-answer-img");
    const ansCap = byId("topic-answer-caption");
    const checkBtn = byId("btn-topic-check");
    const nextBtn = byId("btn-topic-next");

    if (topicChecked) {
      fb.className = "feedback-box " + (topicChecked.ok ? "ok" : "bad");
      fb.innerHTML = "";
      fb.appendChild(document.createTextNode(topicChecked.ok ? PHRASE_OK : PHRASE_BAD));
      const sub = document.createElement("span");
      sub.className = "feedback-sub";
      if (topicChecked.ok) {
        sub.textContent =
          topicChecked.remainingAfter === 0
            ? "Вопрос усвоен и больше не попадётся в этой попытке."
            : "Вопрос попадётся ещё 1 раз вперемешку для закрепления.";
      } else {
        sub.textContent =
          "Верный ответ: " +
          q.correct.join(", ") +
          ". Вопрос вернётся вперемешку, пока не решишь его правильно, и ещё раз для закрепления.";
      }
      fb.appendChild(sub);

      if (q.note) {
        noteEl.classList.remove("hidden");
        noteEl.textContent = q.note;
      } else {
        noteEl.classList.add("hidden");
      }

      if (q.image) setupZoomableImage(ansImg, ansCap, ansImgBox, q);
      else ansImgBox.classList.add("hidden");

      checkBtn.classList.add("hidden");
      nextBtn.classList.remove("hidden");
      nextBtn.textContent = hasPendingDone ? "Завершить тему" : "Следующий вопрос";
    } else {
      fb.className = "feedback-box hidden";
      noteEl.classList.add("hidden");
      ansImgBox.classList.add("hidden");
      checkBtn.classList.remove("hidden");
      checkBtn.disabled = topicSelected.size === 0;
      nextBtn.classList.add("hidden");
    }
  }

  function checkTopicQuestion() {
    if (topicChecked || topicSelected.size === 0) return;
    const sess = state.activeTopics[currentTopicChapter];
    if (!sess || sess.queue.length === 0) return;

    const qid = sess.queue.shift();
    const q = questionMap.get(qid);
    if (!q) {
      saveState();
      renderTopicView();
      return;
    }

    const remBefore = sess.remaining[qid];
    const ok = isExactMatch(topicSelected, q.correct);
    sess.answeredTotal += 1;

    let remainingAfter;
    if (ok) {
      remainingAfter = Math.max(0, remBefore - 1);
      sess.remaining[qid] = remainingAfter;
      if (remainingAfter === 1) {
        insertShuffledAwayFromFront(sess.queue, qid);
      } else {
        state.wrongIds = state.wrongIds.filter((id) => id !== qid);
      }
    } else {
      remainingAfter = REQUIRED_STREAK;
      sess.remaining[qid] = remainingAfter;
      sess.mistakesCount += 1;
      insertShuffledAwayFromFront(sess.queue, qid);
      if (!state.wrongIds.includes(qid)) state.wrongIds.push(qid);
    }

    topicChecked = {
      question: q,
      ok,
      userKeys: Array.from(topicSelected),
      remBefore,
      remainingAfter,
    };

    if (sess.queue.length === 0) {
      lastTopicFinish = {
        chapter: currentTopicChapter,
        answeredTotal: sess.answeredTotal,
        mistakesCount: sess.mistakesCount,
      };
      state.topicCompleted[currentTopicChapter] =
        (Number(state.topicCompleted[currentTopicChapter]) || 0) + 1;
      delete state.activeTopics[currentTopicChapter];
    }

    saveState();
    renderTopicView();
  }

  function nextTopicQuestion() {
    topicChecked = null;
    topicSelected = new Set();
    topicHintOpen = false;
    renderTopicView();
  }

  // ===== ИТОГОВЫЙ ТЕСТ (10 СЛУЧАЙНЫХ, ТАЙМЕР, БЕЗ ПОДСКАЗОК ДО КОНЦА) =====
  function startFinalTest() {
    const pool = getFinalTestPool();
    if (pool.length === 0) {
      alert("Выбери хотя бы одну тему для итогового теста.");
      renderHome();
      showScreen("home");
      return;
    }
    stopTimer();
    const picked = shuffle(pool).slice(0, Math.min(QUESTIONS_PER_TEST, pool.length));
    const durationSec = selectedMinutes * 60;
    const scopeLabel = getFinalScopeLabel(state.selectedFinalChapters);

    session = {
      questions: picked,
      answers: picked.map(() => new Set()),
      currentIndex: 0,
      durationSec,
      remainingSec: durationSec,
      timerId: null,
      finished: false,
      scopeLabel,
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
    el.classList.toggle("warning", session.remainingSec <= 60);
  }

  function renderTestView() {
    const idx = session.currentIndex;
    const total = session.questions.length;
    const question = session.questions[idx];
    const selected = session.answers[idx];
    const isMulti = question.correct.length > 1;

    byId("test-progress-text").textContent = "Вопрос " + (idx + 1) + " из " + total;
    const answeredCount = session.answers.filter((set) => set.size > 0).length;
    byId("test-progress-bar").style.width = (answeredCount / total) * 100 + "%";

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

    byId("test-q-source").textContent =
      question.chapter === 17
        ? "Группы крови, №" + question.number
        : "Глава " + question.chapter + ", №" + question.number;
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
          if (selected.has(opt.key)) selected.delete(opt.key);
          else selected.add(opt.key);
        } else {
          selected.clear();
          selected.add(opt.key);
        }
        renderTestView();
      });

      optionsEl.appendChild(btn);
    });

    byId("btn-prev").disabled = idx === 0;
    byId("btn-next").textContent = idx === total - 1 ? "Завершить тест" : "Далее";
  }

  function finishTest(timedOut) {
    if (!session || session.finished) return;

    if (!timedOut) {
      const unanswered = session.answers.filter((set) => set.size === 0).length;
      if (unanswered > 0) {
        const msg =
          unanswered === 1
            ? "Остался 1 вопрос без ответа. Завершить тест сейчас?"
            : "Осталось вопросов без ответа: " + unanswered + ". Завершить тест сейчас?";
        if (!confirm(msg)) return;
      }
    }

    stopTimer();
    session.finished = true;

    const elapsedSec = Math.min(
      session.durationSec,
      session.durationSec - Math.max(0, session.remainingSec)
    );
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
      return { question, userKeys: Array.from(userSet), ok };
    });

    const total = session.questions.length;
    const passNeeded = Math.min(PASS_SCORE, total);
    const passed = score >= passNeeded;

    state.attempts += 1;
    if (passed) state.passed += 1;
    state.wrongIds = Array.from(wrongSet);
    saveState();

    lastResult = {
      passed,
      score,
      total,
      passNeeded,
      scopeLabel: session.scopeLabel,
      elapsedSec,
      timedOut,
      items,
    };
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

    const scopePart = lastResult.scopeLabel ? " · " + lastResult.scopeLabel : "";
    const baseLine =
      lastResult.score +
      " из " +
      lastResult.total +
      " · время " +
      formatTime(lastResult.elapsedSec) +
      scopePart;
    subEl.textContent = lastResult.passed
      ? baseLine
      : baseLine + " (нужно минимум " + lastResult.passNeeded + ")";

    timeoutEl.classList.toggle("hidden", !lastResult.timedOut);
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
    const extra = r.passed ? "" : " (нужно минимум " + r.passNeeded + ")";
    const scopePart = r.scopeLabel ? " · " + r.scopeLabel : "";
    byId("result-score-line").textContent =
      r.score + " из " + r.total + extra + " · время " + formatTime(r.elapsedSec) + scopePart;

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
      meta.textContent =
        q.chapter === 17
          ? idx + 1 + ". Группы крови, №" + q.number
          : idx + 1 + ". Глава " + q.chapter + ", №" + q.number;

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

      if (q.image) {
        const box = document.createElement("div");
        box.className = "ref-img-box";
        const img = document.createElement("img");
        img.className = "ref-img zoomable";
        const cap = document.createElement("p");
        cap.className = "ref-img-caption";
        box.appendChild(img);
        box.appendChild(cap);
        setupZoomableImage(img, cap, box, q);
        card.appendChild(box);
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
    errHintOpen = false;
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
      const emptyImg = byId("error-empty-img");
      emptyImg.style.display = "block";
      emptyImg.onerror = () => {
        emptyImg.style.display = "none";
      };
      emptyImg.src = IMG_YES;
      return;
    }

    if (errIndex >= errQueue.length) {
      errQueue = shuffle(state.wrongIds);
      errIndex = 0;
    }

    activeWrap.classList.remove("hidden");
    emptyWrap.classList.add("hidden");

    const q = questionMap.get(errQueue[errIndex]);
    if (!q) {
      errQueue.splice(errIndex, 1);
      renderErrorView();
      return;
    }

    const isMulti = q.correct.length > 1;
    const corrSet = new Set(q.correct);

    byId("err-q-source").textContent =
      q.chapter === 17
        ? "Группы крови, №" + q.number
        : "Глава " + q.chapter + ", №" + q.number;
    byId("err-q-type").textContent = isMulti ? "Несколько ответов" : "Один ответ";
    byId("err-q-text").textContent = q.text;

    const hintWrap = byId("err-hint-wrap");
    const hintBtn = byId("btn-err-hint");
    const hintBox = byId("err-hint-img-box");
    const hintImg = byId("err-hint-img");
    const hintCap = byId("err-hint-caption");
    if (q.image && !errChecked) {
      hintWrap.classList.remove("hidden");
      hintBtn.textContent = errHintOpen
        ? "Скрыть схему-подсказку"
        : "Показать схему-подсказку (" + q.image + ")";
      if (errHintOpen) setupZoomableImage(hintImg, hintCap, hintBox, q);
      else hintBox.classList.add("hidden");
    } else {
      hintWrap.classList.add("hidden");
      hintBox.classList.add("hidden");
    }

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
        if (isRight) btn.classList.add("correct");
        else if (isPicked) btn.classList.add("wrong");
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
    const ansImgBox = byId("err-answer-img-box");
    const ansImg = byId("err-answer-img");
    const ansCap = byId("err-answer-caption");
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
      if (q.image) setupZoomableImage(ansImg, ansCap, ansImgBox, q);
      else ansImgBox.classList.add("hidden");
      checkBtn.classList.add("hidden");
      nextBtn.classList.remove("hidden");
    } else {
      fb.className = "feedback-box hidden";
      noteEl.classList.add("hidden");
      ansImgBox.classList.add("hidden");
      checkBtn.classList.remove("hidden");
      checkBtn.disabled = errSelected.size === 0;
      nextBtn.classList.add("hidden");
    }
  }

  function checkErrorQuestion() {
    if (errChecked || errSelected.size === 0) return;
    const q = questionMap.get(errQueue[errIndex]);
    if (!q) return;

    errChecked = true;
    const ok = isExactMatch(errSelected, q.correct);
    if (ok) {
      state.wrongIds = state.wrongIds.filter((id) => id !== q.id);
      saveState();
    }
    renderErrorView();
  }

  function nextErrorQuestion() {
    errIndex += 1;
    errSelected = new Set();
    errChecked = false;
    errHintOpen = false;
    renderErrorView();
  }

  // ===== СОБЫТИЯ =====
  byId("btn-errors").addEventListener("click", startErrorsMode);
  byId("btn-reset").addEventListener("click", () => {
    if (!confirm("Сбросить статистику итоговых тестов, прогресс по темам и список ошибок?")) return;
    state = {
      attempts: 0,
      passed: 0,
      wrongIds: [],
      topicCompleted: {},
      activeTopics: {},
      selectedFinalChapters: allChapters.slice(),
    };
    saveState();
    renderHome();
  });

  // Тема
  byId("btn-topic-home").addEventListener("click", () => {
    topicChecked = null;
    topicSelected = new Set();
    topicHintOpen = false;
    renderHome();
    showScreen("home");
  });
  byId("btn-topic-restart").addEventListener("click", () => {
    if (!confirm("Начать эту тему заново? Текущая попытка сбросится.")) return;
    openTopic(currentTopicChapter, true);
  });
  byId("btn-topic-hint").addEventListener("click", () => {
    topicHintOpen = !topicHintOpen;
    renderTopicView();
  });
  byId("btn-topic-check").addEventListener("click", checkTopicQuestion);
  byId("btn-topic-next").addEventListener("click", nextTopicQuestion);
  byId("btn-topic-repeat").addEventListener("click", () => openTopic(currentTopicChapter, true));
  byId("btn-topic-done-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });
  byId("btn-topic-next-chapter").addEventListener("click", () => {
    const tIdx = TOPICS.findIndex((t) => t.chapter === currentTopicChapter);
    if (tIdx >= 0 && tIdx < TOPICS.length - 1) openTopic(TOPICS[tIdx + 1].chapter, false);
    else startFinalTest();
  });

  // Итоговый тест
  byId("btn-prev").addEventListener("click", () => {
    if (session && session.currentIndex > 0) {
      session.currentIndex -= 1;
      renderTestView();
    }
  });
  byId("btn-next").addEventListener("click", () => {
    if (!session) return;
    if (session.currentIndex === session.questions.length - 1) finishTest(false);
    else {
      session.currentIndex += 1;
      renderTestView();
    }
  });
  byId("btn-finish-now").addEventListener("click", () => finishTest(false));
  byId("btn-exit-test").addEventListener("click", () => {
    if (!confirm("Выйти из итогового теста? Текущая попытка не сохранится.")) return;
    stopTimer();
    session = null;
    renderHome();
    showScreen("home");
  });

  // Результат
  byId("btn-close-modal").addEventListener("click", closeResultModal);
  byId("result-modal").addEventListener("click", (e) => {
    if (e.target === byId("result-modal")) closeResultModal();
  });
  byId("btn-show-modal").addEventListener("click", openResultModal);
  byId("btn-retry-test").addEventListener("click", startFinalTest);
  byId("btn-result-errors").addEventListener("click", startErrorsMode);
  byId("btn-result-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });

  // Ошибки
  byId("btn-err-hint").addEventListener("click", () => {
    errHintOpen = !errHintOpen;
    renderErrorView();
  });
  byId("btn-err-check").addEventListener("click", checkErrorQuestion);
  byId("btn-err-next").addEventListener("click", nextErrorQuestion);
  byId("btn-errors-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });
  byId("btn-err-empty-start").addEventListener("click", startFinalTest);
  byId("btn-err-empty-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });

  // Зум схем
  byId("btn-close-zoom").addEventListener("click", closeZoomModal);
  byId("zoom-modal").addEventListener("click", (e) => {
    if (e.target === byId("zoom-modal")) closeZoomModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!byId("zoom-modal").classList.contains("hidden")) closeZoomModal();
      else if (!byId("result-modal").classList.contains("hidden")) closeResultModal();
    }
  });

  renderHome();
})();
