(function () {
  var root = document.documentElement;
  var body = document.body;
  var toggle = document.querySelector("[data-theme-toggle]");
  var storageKey = "chekhov-theme";
  var readingModeKey = "chekhov-reading-mode";

  function updateTheme(nextTheme) {
    var isDark = nextTheme === "dark";
    root.classList.toggle("dark", isDark);
    try {
      localStorage.setItem(storageKey, nextTheme);
    } catch (error) {}
  }

  if (toggle) {
    toggle.addEventListener("click", function () {
      updateTheme(root.classList.contains("dark") ? "light" : "dark");
    });
  }

  function countWords(node) {
    if (!node || !node.textContent) {
      return 0;
    }

    return node.textContent
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
  }

  function shouldIgnoreKeydown(event) {
    if (!event || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
      return true;
    }

    var target = event.target;
    if (!target || typeof target.closest !== "function") {
      return false;
    }

    return (
      !!target.closest(
        "input, textarea, select, button, a, summary, [contenteditable]:not([contenteditable='false']), [role='button'], [role='link']",
      ) || target.isContentEditable
    );
  }

  function createReaderModeControl(label, value) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "reader-mode-button";
    button.setAttribute("data-reader-mode", value);
    button.textContent = label;
    return button;
  }

  function buildReadingPages(blocks, targetWords) {
    var pages = [];
    var currentBlocks = [];
    var currentWords = 0;

    blocks.forEach(function (block) {
      var tagName = (block.tagName || "").toUpperCase();
      var blockWords = countWords(block);
      var isHeading = /^H[1-3]$/.test(tagName);
      var shouldBreak = false;

      if (currentBlocks.length > 0) {
        if (isHeading && currentWords >= targetWords * 0.55) {
          shouldBreak = true;
        } else if (currentWords >= targetWords && currentBlocks.length >= 6) {
          shouldBreak = true;
        } else if (currentWords >= targetWords * 1.15 && blockWords >= 60) {
          shouldBreak = true;
        } else if (currentBlocks.length >= 11 && blockWords >= 40) {
          shouldBreak = true;
        }
      }

      if (shouldBreak) {
        pages.push(currentBlocks);
        currentBlocks = [];
        currentWords = 0;
      }

      var clone = block.cloneNode(true);
      if (clone.removeAttribute) {
        clone.removeAttribute("id");
      }
      Array.prototype.forEach.call(clone.querySelectorAll("[id]"), function (node) {
        node.removeAttribute("id");
      });
      currentBlocks.push(clone);
      currentWords += blockWords;
    });

    if (currentBlocks.length > 0) {
      pages.push(currentBlocks);
    }

    return pages;
  }

  function initPagedReading(onChange) {
    if (body.getAttribute("data-progress-page") !== "true") {
      return null;
    }

    var article = document.querySelector(".story-article");
    var prose = document.querySelector(".prose-reading");
    if (!article || !prose) {
      return null;
    }

    var blocks = Array.prototype.filter.call(prose.children, function (node) {
      return node && node.nodeType === 1;
    });
    var totalWords = blocks.reduce(function (sum, block) {
      return sum + countWords(block);
    }, 0);

    if (blocks.length < 18 || totalWords < 4500) {
      return null;
    }

    prose.classList.add("prose-reading-scroll");

    var controls = document.createElement("div");
    controls.className = "reader-mode-bar ui";

    var modeGroup = document.createElement("div");
    modeGroup.className = "reader-mode-toggle";
    var scrollButton = createReaderModeControl("Scroll", "scroll");
    var pagedButton = createReaderModeControl("Paged", "paged");
    modeGroup.appendChild(scrollButton);
    modeGroup.appendChild(pagedButton);

    var status = document.createElement("p");
    status.className = "reader-page-status";

    var nav = document.createElement("div");
    nav.className = "reader-page-nav";
    var previousButton = document.createElement("button");
    previousButton.type = "button";
    previousButton.className = "reader-page-button";
    previousButton.textContent = "Previous page";
    var nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.className = "reader-page-button";
    nextButton.textContent = "Next page";
    nav.appendChild(previousButton);
    nav.appendChild(nextButton);

    controls.appendChild(modeGroup);
    controls.appendChild(status);
    controls.appendChild(nav);

    var paged = document.createElement("div");
    paged.className = "prose-reading prose-reading-paged";
    paged.hidden = true;

    prose.parentNode.insertBefore(controls, prose);
    prose.parentNode.insertBefore(paged, prose.nextSibling);

    var state = {
      mode: "scroll",
      pageIndex: 0,
      pages: [],
    };

    function syncPageMarkup() {
      Array.prototype.forEach.call(paged.children, function (page, index) {
        var isActive = index === state.pageIndex;
        page.hidden = !isActive;
        page.setAttribute("aria-hidden", isActive ? "false" : "true");
        page.setAttribute("data-active", isActive ? "true" : "false");
      });
    }

    function scrollReaderIntoView() {
      var top = controls.getBoundingClientRect().top + window.scrollY - 104;
      window.scrollTo({
        top: Math.max(top, 0),
        behavior: "smooth",
      });
    }

    function updateControls(shouldScroll) {
      var isPaged = state.mode === "paged";
      body.setAttribute("data-reading-mode", isPaged ? "paged" : "scroll");
      body.setAttribute(
        "data-reader-last-page",
        !isPaged || state.pageIndex >= state.pages.length - 1 ? "true" : "false",
      );

      prose.hidden = isPaged;
      paged.hidden = !isPaged;
      scrollButton.setAttribute("data-active", isPaged ? "false" : "true");
      pagedButton.setAttribute("data-active", isPaged ? "true" : "false");
      previousButton.disabled = !isPaged || state.pageIndex <= 0;
      nextButton.disabled = !isPaged || state.pageIndex >= state.pages.length - 1;
      status.textContent = isPaged
        ? "Page " + (state.pageIndex + 1) + " of " + state.pages.length
        : "Continuous scroll";

      syncPageMarkup();
      if (typeof onChange === "function") {
        onChange();
      }

      if (isPaged && shouldScroll) {
        scrollReaderIntoView();
      }
    }

    function setMode(nextMode, shouldScroll) {
      state.mode = nextMode === "paged" ? "paged" : "scroll";
      try {
        localStorage.setItem(readingModeKey, state.mode);
      } catch (error) {}
      updateControls(shouldScroll !== false);
    }

    function setPage(nextIndex, shouldScroll) {
      var clamped = Math.max(0, Math.min(nextIndex, state.pages.length - 1));
      if (clamped === state.pageIndex) {
        return;
      }

      state.pageIndex = clamped;
      updateControls(shouldScroll !== false);
    }

    function rebuildPages() {
      var targetWords = window.matchMedia("(max-width: 760px)").matches ? 950 : 1450;
      var previousRatio =
        state.pages.length > 1 ? state.pageIndex / (state.pages.length - 1) : 0;

      state.pages = buildReadingPages(blocks, targetWords);
      paged.innerHTML = "";

      state.pages.forEach(function (pageBlocks, index) {
        var page = document.createElement("section");
        page.className = "reader-sheet";
        page.setAttribute("data-reader-page", "");
        page.setAttribute("data-reader-page-index", String(index));
        pageBlocks.forEach(function (block) {
          page.appendChild(block);
        });
        paged.appendChild(page);
      });

      state.pageIndex =
        state.pages.length > 1 ? Math.min(Math.round(previousRatio * (state.pages.length - 1)), state.pages.length - 1) : 0;
      updateControls(false);
    }

    previousButton.addEventListener("click", function () {
      setPage(state.pageIndex - 1);
    });

    nextButton.addEventListener("click", function () {
      setPage(state.pageIndex + 1);
    });

    scrollButton.addEventListener("click", function () {
      setMode("scroll");
    });

    pagedButton.addEventListener("click", function () {
      setMode("paged");
    });

    document.addEventListener("keydown", function (event) {
      if (state.mode !== "paged" || shouldIgnoreKeydown(event)) {
        return;
      }

      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        setPage(state.pageIndex + 1);
      }

      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        setPage(state.pageIndex - 1);
      }
    });

    var resizeTimer = null;
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(rebuildPages, 180);
    });

    rebuildPages();

    if (state.pages.length < 2) {
      controls.remove();
      paged.remove();
      prose.classList.remove("prose-reading-scroll");
      return null;
    }

    var initialMode = "paged";
    try {
      var storedMode = localStorage.getItem(readingModeKey);
      if (storedMode === "scroll" || storedMode === "paged") {
        initialMode = storedMode;
      }
    } catch (error) {}

    setMode(initialMode, false);

    return {
      isPagedMode: function () {
        return state.mode === "paged";
      },
      progressRatio: function () {
        if (state.mode !== "paged" || state.pages.length === 0) {
          return null;
        }

        return (state.pageIndex + 1) / state.pages.length;
      },
    };
  }

  function initStoryIndexPagination() {
    var sections = Array.prototype.filter.call(
      document.querySelectorAll(".list-section"),
      function (section) {
        return !!section.querySelector(".story-list > li");
      },
    );

    if (!sections.length) {
      return;
    }

    var pageSizes = [20, 50, 100];
    var sizeStoragePrefix = "chekhov-story-index-page-size:";

    sections.forEach(function (section, sectionIndex) {
      var storyItems = Array.prototype.slice.call(section.querySelectorAll(".story-list > li"));
      if (storyItems.length <= pageSizes[0]) {
        return;
      }

      var groups = Array.prototype.slice.call(section.querySelectorAll(".story-group"));
      var sectionHeading = section.querySelector(".section-heading");
      var storageKey = sizeStoragePrefix + (section.id || String(sectionIndex));

      var controls = document.createElement("div");
      controls.className = "story-index-pagination ui";

      var sizeControls = document.createElement("div");
      sizeControls.className = "story-index-size";
      var sizeLabel = document.createElement("span");
      sizeLabel.className = "story-index-label";
      sizeLabel.textContent = "Stories per page";
      sizeControls.appendChild(sizeLabel);

      var sizeOptions = document.createElement("div");
      sizeOptions.className = "story-index-size-options";
      var sizeButtons = pageSizes.map(function (size) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "story-index-size-button";
        button.textContent = String(size);
        button.setAttribute("data-page-size", String(size));
        sizeOptions.appendChild(button);
        return button;
      });
      sizeControls.appendChild(sizeOptions);

      var status = document.createElement("p");
      status.className = "story-index-status";

      var nav = document.createElement("div");
      nav.className = "story-index-nav";
      var previousButton = document.createElement("button");
      previousButton.type = "button";
      previousButton.className = "story-index-button";
      previousButton.textContent = "Previous";
      var nextButton = document.createElement("button");
      nextButton.type = "button";
      nextButton.className = "story-index-button";
      nextButton.textContent = "Next";
      nav.appendChild(previousButton);
      nav.appendChild(nextButton);

      controls.appendChild(sizeControls);
      controls.appendChild(status);
      controls.appendChild(nav);

      if (sectionHeading) {
        sectionHeading.insertAdjacentElement("afterend", controls);
      } else if (section.firstChild) {
        section.insertBefore(controls, section.firstChild);
      } else {
        section.appendChild(controls);
      }

      var state = {
        pageSize: pageSizes[0],
        pageIndex: 0,
      };

      function updateGroupVisibility() {
        groups.forEach(function (group) {
          var hasVisibleStories = !!group.querySelector(".story-list > li:not([hidden])");
          group.hidden = !hasVisibleStories;
        });
      }

      function updateView() {
        var pageCount = Math.max(Math.ceil(storyItems.length / state.pageSize), 1);
        var clampedPageIndex = Math.max(0, Math.min(state.pageIndex, pageCount - 1));
        var start = clampedPageIndex * state.pageSize;
        var end = Math.min(start + state.pageSize, storyItems.length);

        state.pageIndex = clampedPageIndex;

        storyItems.forEach(function (item, index) {
          item.hidden = index < start || index >= end;
        });

        updateGroupVisibility();

        status.textContent =
          "Showing " + (start + 1) + "-" + end + " of " + storyItems.length + " stories";
        previousButton.disabled = state.pageIndex <= 0;
        nextButton.disabled = state.pageIndex >= pageCount - 1;

        sizeButtons.forEach(function (button) {
          var isActive = Number(button.getAttribute("data-page-size")) === state.pageSize;
          button.setAttribute("data-active", isActive ? "true" : "false");
          button.setAttribute("aria-pressed", isActive ? "true" : "false");
        });
      }

      function setPage(nextIndex) {
        state.pageIndex = nextIndex;
        updateView();
      }

      function setPageSize(nextSize) {
        if (nextSize === state.pageSize) {
          return;
        }

        var anchorStoryIndex = state.pageIndex * state.pageSize;
        state.pageSize = nextSize;
        state.pageIndex = Math.floor(anchorStoryIndex / state.pageSize);

        try {
          localStorage.setItem(storageKey, String(nextSize));
        } catch (error) {}

        updateView();
      }

      previousButton.addEventListener("click", function () {
        setPage(state.pageIndex - 1);
      });

      nextButton.addEventListener("click", function () {
        setPage(state.pageIndex + 1);
      });

      sizeButtons.forEach(function (button) {
        button.addEventListener("click", function () {
          var nextSize = Number(button.getAttribute("data-page-size"));
          if (pageSizes.indexOf(nextSize) !== -1) {
            setPageSize(nextSize);
          }
        });
      });

      try {
        var storedSize = Number(localStorage.getItem(storageKey));
        if (pageSizes.indexOf(storedSize) !== -1) {
          state.pageSize = storedSize;
        }
      } catch (error) {}

      updateView();
    });
  }

  initStoryIndexPagination();

  if (body.getAttribute("data-progress-page") === "true") {
    var bar = document.querySelector("[data-reading-progress] span");
    var updateProgress = function () {};
    var reader = initPagedReading(function () {
      updateProgress();
    });

    if (bar) {
      updateProgress = function () {
        if (reader && reader.isPagedMode()) {
          var pagedRatio = reader.progressRatio();
          bar.style.width = (pagedRatio || 0) * 100 + "%";
          return;
        }

        var el = document.documentElement;
        var max = el.scrollHeight - el.clientHeight;
        var ratio = max > 0 ? Math.min(el.scrollTop / max, 1) : 0;
        bar.style.width = ratio * 100 + "%";
      };

      updateProgress();
      window.addEventListener("scroll", updateProgress, { passive: true });
      window.addEventListener("resize", updateProgress);
    }
  }
})();
