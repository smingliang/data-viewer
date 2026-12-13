try {
  if (localStorage.getItem('datalens:theme') === 'dark') {
    document.documentElement.dataset.theme = 'dark';
    document.querySelector('[name="theme-color"]').content = '#10151e';
  }
} catch { /* 无存储权限时使用浅色 */ }
