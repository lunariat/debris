// Show one wireframe section and update its button and footer number.
/* https://www.andrewconnell.com/courses-modules/teams-tabs/tab-project-overview-convert-to-single-page-app-spa/ */
function switchPage(pageId) {
  const pages = ['home', 'orbit', 'data', 'ethics'];
  const pageNumbers = { 'home': 1, 'orbit': 2, 'data': 3, 'ethics': 4 };

  pages.forEach(p => {
    const pageEl = document.getElementById(`page-${p}`);
    const navBtn = document.getElementById(`nav-${p}`);
    if (p === pageId) {
      pageEl.classList.remove('hidden');
      navBtn.classList.add('btn-wf-active');
    } else {
      pageEl.classList.add('hidden');
      navBtn.classList.remove('btn-wf-active');
    }
  });

  document.getElementById('page-num-display').innerText = pageNumbers[pageId];

}
