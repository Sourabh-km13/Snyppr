async page => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const root = 'http://127.0.0.1:5173';
  await page.goto('about:blank');
  await page.goto(root + '/#pricing');
  await page.waitForFunction(() => {
    const heading = document.querySelector('#pricing h2')?.getBoundingClientRect();
    return heading && heading.top >= 0 && heading.bottom <= innerHeight;
  });
  await page.goto(root);
  await page.locator('#about').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const faq = page.locator('.faq-row button');
  check(await faq.count() === 6 && await page.locator('.faq-row [aria-expanded=true]').count() === 0, 'Collapsed FAQ rows');
  await faq.first().focus();
  await faq.first().press('Space');
  await faq.nth(1).press('Enter');
  check(await page.locator('.faq-row p:visible').count() === 2, 'Independent keyboard expansion');
  await faq.nth(1).click();
  await page.locator('.faq-row p').nth(1).waitFor({state:'hidden'});
  check(await page.locator('.faq-row p:visible').count() === 1, 'Pointer collapse');
  const form = page.locator('.question-form');
  for (const [label, value] of [['Name', 'Preview Tester'], ['Email', 'tester@example.test'], ['Contact Number', '0000000000'], ['Subject', 'Preview question'], ['Question', 'Where can I read about the platform?']]) {
    await form.getByLabel(label).fill(value);
  }
  await form.getByRole('button', {name:'Send Question'}).click();
  await form.getByText('Message sent!').waitFor();
  await form.getByRole('button', {name:'Ask Another Question'}).click();
  check(await form.getByLabel('Subject').inputValue() === '', 'Form reset');

  const initialQuote = await page.locator('#testimonials figure[aria-hidden=false] blockquote').innerText();
  await page.waitForTimeout(5200);
  check(await page.locator('#testimonials figure[aria-hidden=false] blockquote').innerText() === initialQuote, 'Testimonial remains until a reader advances');
  const monthly = page.getByRole('radio', {name:'Monthly'});
  await monthly.focus();
  await page.keyboard.down('ArrowRight');
  await page.getByRole('radio', {name:/Yearly/, checked:true}).waitFor();
  await page.keyboard.up('ArrowRight');

  for (const [width, height] of [[1440,900],[820,1180],[390,844]]) {
    await page.setViewportSize({width, height});
    for (const theme of ['neo-dark','neo-light']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) {
        await page.getByRole('button', {name:/Switch to .* mode/}).first().click();
      }
      check(await page.locator('html').getAttribute('data-theme') === theme, 'Applied theme');
      for (const reducedMotion of ['no-preference','reduce']) {
        await page.emulateMedia({reducedMotion});
        for (const [name, at, selector] of [['Market sessions', .52, '.session'], ['News & calendar', .69, '.event']]) {
          await page.evaluate(at => {
            const section = document.querySelector('#features');
            const stage = section.querySelector('.stage');
            const top = scrollY + section.getBoundingClientRect().top;
            window.scrollTo({top: top + (section.offsetHeight - stage.offsetHeight) * at, behavior:'instant'});
          }, at);
          await page.waitForFunction(name => document.querySelector('#features .stage').dataset.chapter === name, name);
          const layout = await page.locator('#features .stage').evaluate((stage, selector) => {
            const text = stage.querySelector('.copy').getBoundingClientRect();
            const visual = stage.querySelector('.theatre').getBoundingClientRect();
            const mask = stage.querySelector('.mask').getBoundingClientRect();
            const story = stage.querySelector('.story[aria-hidden=false]');
            const paragraph = story.querySelector('p').getBoundingClientRect();
            const heading = story.querySelector('h2');
            const stop = story.querySelector('.story-stop');
            const images = [...stage.querySelectorAll(selector + ' .showcase-pair img')];
            const bounds = images.map(image => image.getBoundingClientRect());
            return {
              separate: innerWidth > 720 ? visual.right <= text.left + 1 : text.bottom <= visual.top + 1,
              fits: paragraph.bottom <= mask.bottom + 1 && heading.scrollWidth <= heading.clientWidth + 1,
              punctuation: stop && getComputedStyle(stop).color === 'rgb(197, 169, 255)'
                && parseFloat(getComputedStyle(stop).fontSize) > parseFloat(getComputedStyle(heading).fontSize),
              loaded: images.length === 2 && images.every(image => image.complete && image.naturalWidth > 0),
              paired: innerWidth > 720 ? bounds[0].right <= bounds[1].left + 1 : bounds[0].bottom <= bounds[1].top + 1,
            };
          }, selector);
          check(Object.values(layout).every(Boolean), 'Showcase layout '+width+' '+name+' '+JSON.stringify(layout));
        }
        const scrollToFrame = async fraction => {
          await page.evaluate(f => {
            const section = document.querySelector('#features');
            const stage = section.querySelector('.stage');
            const bottom = scrollY + section.getBoundingClientRect().bottom;
            window.scrollTo({top: bottom - stage.offsetHeight + stage.offsetHeight * f, behavior:'instant'});
          }, fraction);
          await page.waitForFunction(() => document.querySelector('.stage').dataset.chapter === 'Consultation');
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          return page.locator('#about').evaluate(el => {
            const headline = el.querySelector('.mission-mask span');
            const transform = getComputedStyle(headline).transform;
            return {
              offset: transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42 / headline.offsetHeight * 100,
              gap: Math.abs(document.querySelector('.rig').getBoundingClientRect().bottom - el.getBoundingClientRect().top)
            };
          });
        };
        const start = await scrollToFrame(.01);
        const middle = await scrollToFrame(.25);
        await scrollToFrame(.65);
        const reverse = await scrollToFrame(.25);
        check(start.gap < 4, 'Screen edge alignment at '+width+' gap '+ start.gap);
        check(Math.abs(middle.offset - reverse.offset) < 1 && (reducedMotion === 'reduce' ? middle.offset === 0 : middle.offset > 10 && middle.offset < 90), 'Reversible headline '+JSON.stringify({middle,reverse,width,reducedMotion}));
        check(await page.locator('.lower-home').evaluate(el=>el.scrollWidth <= innerWidth), 'Horizontal overflow');
        const quote = page.locator('#testimonials figure[aria-hidden=false] figcaption');
        const author = await quote.textContent();
        await page.getByRole('button', {name:'Previous testimonial'}).click();
        check((await quote.textContent()).includes('Ananya'), 'Backwards wrap');
        const authorTop = await quote.evaluate(el=>el.offsetTop);
        for (let i=0; i<6; i++) {
          await page.getByRole('button', {name:'Next testimonial'}).click();
          check(await quote.evaluate(el=>el.offsetTop) === authorTop, 'Stable quote attribution');
        }
        await page.getByRole('button', {name:'Next testimonial'}).click();
        check(await quote.textContent() === author, 'Forward wrap');
        const scene = page.locator('#testimonials .rising-arc');
        await scene.focus();
        await scene.press('ArrowRight');
        check((await quote.textContent()).includes('Priya'), 'Arc arrow navigation');
        await scene.press('ArrowLeft');
        check(await quote.textContent() === author, 'Reverse with keyboard');
        const socialLinks = page.locator('a[href^="https://x.com/"], a[href^="https://www.instagram.com/"], a[href^="https://www.facebook.com/"]');
        check(await socialLinks.count() === 3, 'One link per social platform');
        check(await page.locator('footer#community a[target="_blank"]').count() === 3, 'Social links in the footer');
        const twitter = page.locator('footer#community').getByRole('link', {name:'Twitter', exact:true});
        await twitter.focus();
        check(await twitter.evaluate(el => el.matches(':focus')), 'Focusable footer social link');
        await page.locator('.footer-links a').first().focus();
        check(await page.locator('.footer-links a').first().getAttribute('href') === '#pricing', 'Footer pricing anchor');
        for (const [cycle,prices] of [['Yearly','₹0|₹10,999|₹15,999'],['Monthly','₹0|₹999|₹1,499']]) {
          await page.getByRole('radio',{name:new RegExp(cycle)}).click();
          await page.getByRole('radio',{name:new RegExp(cycle), checked:true}).waitFor();
          check((await page.locator('.plan-price').allTextContents()).join('|') === prices, 'Exact '+cycle+' prices');
        }
        if (width === 1440) {
          const plan = page.locator('.comparison-plan').first();
          await plan.hover();
          await page.waitForTimeout(300);
          const styles = await plan.evaluate(el => ({scale: getComputedStyle(el).scale, rotate: getComputedStyle(el).rotate}));
          check(reducedMotion === 'reduce' ? styles.scale === 'none' && styles.rotate === 'none'
            : Number(styles.scale) > 1 && styles.rotate !== 'none', 'Pricing hover and reduced motion '+JSON.stringify(styles));
          await page.mouse.move(1, 1);
          await page.waitForTimeout(300);
        }
        const aligned = await page.locator('.comparison-plan').evaluateAll(plans =>
          ['h3','.plan-price','ul','button'].every(selector => {
            const tops = plans.map(plan=>plan.querySelector(selector).getBoundingClientRect().top);
            return innerWidth <= 720 ? tops[0]<tops[1] && tops[1]<tops[2] : Math.max(...tops)-Math.min(...tops)<2;
          }));
        check(aligned, 'Plan layout '+width);
      }
    }
  }
  for (let index=0; index<3; index++) {
    await page.locator('.comparison-plan button').nth(index).click();
    await page.waitForURL(root+'/signup');
    await page.goBack();
    await page.locator('#pricing').waitFor();
  }
  for (const path of ['/traders', '/traders/example', '/watchlist', '/refund', '/pricing', '/analytics', '/admin/setups', '/admin/development', '/admin/consultations', '/admin/ai-copilot']) {
    await page.goto(root + path);
    await page.getByRole('heading', {name:'Page Not Found'}).waitFor();
    check(new URL(page.url()).pathname === path, 'Retired URL no longer redirects: ' + path);
  }
  await page.goto(root + '/terms');
  await page.getByRole('link', {name:'contact support', exact:true}).click();
  await page.waitForURL(root + '/contact-us');
  return 'Passed FAQ, preview form, quote wraparound, prices, guest CTAs, reversible handoff, retired routes and refund support navigation';
}
