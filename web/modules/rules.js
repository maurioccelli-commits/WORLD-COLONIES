(() => {
  const index = document.getElementById("rulesIndex");
  const details = document.getElementById("rulesDetails");
  const back = document.getElementById("rulesBack");
  if (!index || !details || !back) return;

  function showRule(key) {
    const target = document.getElementById("rule-" + key);
    if (!target || !details.contains(target)) return;
    index.classList.add("hidden");
    details.classList.remove("hidden");
    details.querySelectorAll(".ruleDetail").forEach((panel) => {
      panel.classList.toggle("hidden", panel !== target);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showIndex() {
    details.classList.add("hidden");
    index.classList.remove("hidden");
    details.querySelectorAll(".ruleDetail").forEach((panel) => panel.classList.add("hidden"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  index.addEventListener("click", (event) => {
    const card = event.target.closest("[data-rule-open]");
    if (card && index.contains(card)) showRule(card.dataset.ruleOpen);
  });
  back.addEventListener("click", showIndex);
})();
