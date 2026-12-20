try {
  const value = localStorage.getItem('tchk-demo.theme')
  if (value === 'dark' || (value !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches))
    document.documentElement.classList.add('dark')
} catch {}
