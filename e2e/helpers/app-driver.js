const { baseUrl } = require('../config');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function api(token, method, url, body) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res;
    try {
      res = await fetch(baseUrl + url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      lastError = e;
      await sleep(400 * attempt);
      continue;
    }

    const text = await res.text();
    if (!res.ok) {
      throw new Error(method + ' ' + url + ' -> ' + res.status + ' ' + text.slice(0, 240));
    }
    return text ? JSON.parse(text) : null;
  }
  throw lastError;
}
async function signIn(player) {
  try {
    return (
      await api(null, 'POST', '/api/auth/login', {
        username: player.username,
        password: player.password,
      })
    ).token;
  } catch {
    return (
      await api(null, 'POST', '/api/auth/register', {...({
        username: player.username,
        email: player.email || player.username + '@example.invalid',
        password: player.password,
      }), acceptedTerms:true})
    ).token;
  }
}
async function signInThroughTheForm(d, { By, until }, player) {
  const stale = (e) => /stale element|not attached|element not found/i.test(String(e && e.message));

  for (let attempt = 1; ; attempt++) {
    try {
      await d.get(baseUrl + '/login');
      await d.wait(until.elementLocated(By.id('username')), 20000);
      await sleep(250); // let the form finish settling before touching it

      await (await d.findElement(By.id('username'))).sendKeys(player.username);
      await (await d.findElement(By.id('password'))).sendKeys(player.password);
      await (await d.findElement(By.css('.submit-btn'))).click();

      await d.wait(async () => !(await d.getCurrentUrl()).includes('/login'), 20000);
      return;
    } catch (e) {
      if (attempt >= 3 || !stale(e)) throw e;
      await sleep(600);
    }
  }
}
module.exports = {api, signIn, signInThroughTheForm, sleep};
