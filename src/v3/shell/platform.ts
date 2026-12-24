/** The page is running inside the Mac app's own window (it says so in the URL and in its user agent). */
export const isMacApp = new URLSearchParams(window.location.search).get('platform') === 'macos'
  || navigator.userAgent.includes('ParcoursMac')
