'use strict';
// Chat assistant widget: open/close, sending messages, replies and error handling.
const assert = require('assert');
const h = require('../lib/helpers');

const SERVER_ERROR_REPLY = "I'm sorry, I encountered an error connecting to the server.";
const NETWORK_ERROR_REPLY = "I'm sorry, an error occurred while processing your request.";

h.suite('Chat Assistant', (ctx) => {
  const load = (cfg) => h.open(ctx.driver, cfg);
  const openChatPage = async (cfg) => { await load(cfg); await h.openChat(ctx.driver); };
  const typingCount = () => h.countCss(ctx.driver, '#chat-messages .typing-indicator');
  const chatCalls = () => h.callsTo(ctx.driver, 'POST', '/api/chat');

  // Waits for the newest bubble to contain `expected` and the typing dots to be gone.
  const waitLast = (expected) => ctx.driver.wait(async () => {
    const msgs = await h.chatMessages(ctx.driver);
    const last = msgs[msgs.length - 1];
    return !!last && last.text.includes(expected) && (await typingCount()) === 0;
  }, 8000, `chat never showed a message containing "${expected}"`);

  const sendAndWait = async (message, expectedReply) => {
    await h.sendChat(ctx.driver, message);
    await waitLast(expectedReply !== undefined ? expectedReply : `Echo: ${message.trim()}`);
  };

  // ---------------------------------------------------------- initial -----
  describe('Initial state', function () {
    it('shows the floating chat button', async function () {
      await load();
      assert.ok(await h.isDisplayed(ctx.driver, 'chat-toggle-btn'));
    });

    it('keeps the panel closed on load', async function () {
      await load();
      assert.ok(await h.isHiddenClass(ctx.driver, 'chat-panel'));
    });

    it('titles the panel "SpendAgent Assistant"', async function () {
      await openChatPage();
      assert.strictEqual((await h.textsCss(ctx.driver, '#chat-panel .chat-header h3'))[0], 'SpendAgent Assistant');
    });

    it('greets the user with an assistant message', async function () {
      await openChatPage();
      const msgs = await h.chatMessages(ctx.driver);
      assert.strictEqual(msgs.length, 1);
      assert.ok(msgs[0].cls.includes('assistant'), msgs[0].cls);
      assert.ok(msgs[0].text.startsWith("Hi! I'm your SpendAgent AI assistant."), msgs[0].text);
    });

    it('shows the message input with a placeholder', async function () {
      await openChatPage();
      assert.strictEqual(await h.attr(ctx.driver, 'chat-input', 'placeholder'), 'Type your message...');
    });

    it('labels the send button "Send"', async function () {
      await openChatPage();
      assert.strictEqual(await h.text(ctx.driver, 'send-chat-btn'), 'Send');
    });

    it('starts with an empty input', async function () {
      await openChatPage();
      assert.strictEqual(await h.value(ctx.driver, 'chat-input'), '');
    });
  });

  // ------------------------------------------------------- open / close ---
  describe('Opening and closing', function () {
    it('opens the panel when the chat button is clicked', async function () {
      await openChatPage();
      assert.ok(await h.isDisplayed(ctx.driver, 'chat-panel'));
    });

    it('closes the panel when the chat button is clicked again', async function () {
      await openChatPage();
      await h.byId(ctx.driver, 'chat-toggle-btn').then((e) => e.click());
      await ctx.driver.wait(async () => await h.isHiddenClass(ctx.driver, 'chat-panel'), 5000);
    });

    it('closes the panel with the close (x) button', async function () {
      await openChatPage();
      await h.byId(ctx.driver, 'close-chat-btn').then((e) => e.click());
      await ctx.driver.wait(async () => await h.isHiddenClass(ctx.driver, 'chat-panel'), 5000);
    });

    it('can be reopened after being closed', async function () {
      await openChatPage();
      await h.byId(ctx.driver, 'close-chat-btn').then((e) => e.click());
      await h.openChat(ctx.driver);
      assert.ok(await h.isDisplayed(ctx.driver, 'chat-panel'));
    });

    it('keeps the conversation when the panel is closed and reopened', async function () {
      await openChatPage();
      await sendAndWait('remember me');
      await h.byId(ctx.driver, 'close-chat-btn').then((e) => e.click());
      await h.openChat(ctx.driver);
      assert.strictEqual((await h.chatMessages(ctx.driver)).length, 3);
    });

    ['scanner', 'admin', 'tracker', 'ledger'].forEach((screen) => {
      it(`stays open while navigating to the ${screen} screen`, async function () {
        await openChatPage();
        await h.gotoScreen(ctx.driver, screen);
        assert.ok(await h.isDisplayed(ctx.driver, 'chat-panel'));
      });
    });
  });

  // ---------------------------------------------------------- sending -----
  describe('Sending messages', function () {
    it('shows the user message in a "user" bubble', async function () {
      await openChatPage();
      await sendAndWait('hello');
      const user = (await h.chatMessages(ctx.driver))[1];
      assert.ok(user.cls.includes('user'), user.cls);
      assert.strictEqual(user.text, 'hello');
    });

    it('shows the assistant reply in an "assistant" bubble', async function () {
      await openChatPage();
      await sendAndWait('hello');
      const reply = (await h.chatMessages(ctx.driver))[2];
      assert.ok(reply.cls.includes('assistant'), reply.cls);
      assert.strictEqual(reply.text, 'Echo: hello');
    });

    it('sends the message when Enter is pressed', async function () {
      await openChatPage();
      await h.sendChat(ctx.driver, 'via enter', { viaEnter: true });
      await waitLast('Echo: via enter');
    });

    it('clears the input after sending', async function () {
      await openChatPage();
      await sendAndWait('clear me');
      assert.strictEqual(await h.value(ctx.driver, 'chat-input'), '');
    });

    it('posts {message} to /api/chat', async function () {
      await openChatPage();
      await sendAndWait('what is the meal limit?');
      const call = (await chatCalls())[0];
      assert.deepStrictEqual(call.body, { message: 'what is the meal limit?' });
    });

    it('trims whitespace around the message', async function () {
      await openChatPage();
      await h.sendChat(ctx.driver, '  padded  ');
      await waitLast('Echo: padded');
      assert.strictEqual((await chatCalls())[0].body.message, 'padded');
    });

    it('ignores an empty message', async function () {
      await openChatPage();
      await h.sendChat(ctx.driver, '');
      await ctx.driver.sleep(400);
      assert.strictEqual((await chatCalls()).length, 0);
      assert.strictEqual((await h.chatMessages(ctx.driver)).length, 1);
    });

    it('ignores a whitespace-only message', async function () {
      await openChatPage();
      await h.sendChat(ctx.driver, '     ');
      await ctx.driver.sleep(400);
      assert.strictEqual((await chatCalls()).length, 0);
    });

    it('ignores Enter on an empty input', async function () {
      await openChatPage();
      await h.sendChat(ctx.driver, '', { viaEnter: true });
      await ctx.driver.sleep(400);
      assert.strictEqual((await chatCalls()).length, 0);
    });

    it('keeps several messages in order', async function () {
      await openChatPage();
      for (const m of ['one', 'two', 'three']) await sendAndWait(m);
      const msgs = await h.chatMessages(ctx.driver);
      assert.deepStrictEqual(msgs.map((x) => x.text), [
        msgs[0].text, 'one', 'Echo: one', 'two', 'Echo: two', 'three', 'Echo: three']);
    });

    it('works from the tracker screen as well', async function () {
      await load();
      await h.gotoScreen(ctx.driver, 'tracker');
      await h.openChat(ctx.driver);
      await sendAndWait('from tracker');
    });
  });

  // ------------------------------------------------------ message content ---
  describe('Message content handling', function () {
    ['你好', 'Hello & goodbye', 'SELECT * FROM users;--', '12345', 'Émile à Paris', 'a'.repeat(400)].forEach((msg) => {
      it(`round-trips "${msg.length > 24 ? msg.slice(0, 20) + '...' : msg}"`, async function () {
        await openChatPage();
        await sendAndWait(msg);
        assert.strictEqual((await h.chatMessages(ctx.driver))[1].text, msg);
      });
    });

    it('round-trips a message containing an emoji', async function () {
      await openChatPage();
      await h.setValue(ctx.driver, 'chat-input', 'great job 😀');
      await h.byId(ctx.driver, 'send-chat-btn').then((e) => e.click());
      await waitLast('Echo: great job 😀');
    });

    it('shows HTML typed by the user as plain text', async function () {
      await openChatPage();
      await sendAndWait('<b>bold</b>');
      assert.strictEqual((await h.chatMessages(ctx.driver))[1].text, '<b>bold</b>');
      assert.strictEqual(await h.countCss(ctx.driver, '#chat-messages b'), 0);
    });

    it('shows HTML in an assistant reply as plain text', async function () {
      await openChatPage({ chatReply: '<i>italic</i>' });
      await sendAndWait('hi', '<i>italic</i>');
      assert.strictEqual(await h.countCss(ctx.driver, '#chat-messages i'), 0);
    });

    it('does not execute script-like input', async function () {
      await openChatPage();
      await sendAndWait('<img src=x onerror="window.__xss=1">');
      assert.strictEqual(await ctx.driver.executeScript('return window.__xss === undefined;'), true);
    });
  });

  // --------------------------------------------------- loading and errors ---
  describe('Typing indicator and errors', function () {
    it('shows the typing indicator while waiting for a reply', async function () {
      await openChatPage({ overrides: { 'POST /api/chat': { hang: true } } });
      await h.sendChat(ctx.driver, 'slow one');
      await ctx.driver.wait(async () => (await typingCount()) === 1, 5000);
    });

    it('removes the typing indicator once the reply arrives', async function () {
      await openChatPage();
      await sendAndWait('quick');
      assert.strictEqual(await typingCount(), 0);
    });

    it('waits for a delayed reply', async function () {
      await openChatPage({ overrides: { 'POST /api/chat': { delay: 1500, body: { response: 'Finally here.' } } } });
      await h.sendChat(ctx.driver, 'be patient');
      await waitLast('Finally here.');
    });

    it('shows a friendly message when the server returns an error', async function () {
      await openChatPage({ overrides: { 'POST /api/chat': { status: 500, body: {} } } });
      await h.sendChat(ctx.driver, 'break it');
      await waitLast(SERVER_ERROR_REPLY);
    });

    it('shows a friendly message on a network failure', async function () {
      await openChatPage({ overrides: { 'POST /api/chat': { networkError: true } } });
      await h.sendChat(ctx.driver, 'offline');
      await waitLast(NETWORK_ERROR_REPLY);
    });

    it('removes the typing indicator after a failure', async function () {
      await openChatPage({ overrides: { 'POST /api/chat': { status: 500, body: {} } } });
      await h.sendChat(ctx.driver, 'break it');
      await waitLast(SERVER_ERROR_REPLY);
      assert.strictEqual(await typingCount(), 0);
    });

    it('lets the user keep chatting after a failure', async function () {
      await openChatPage({ overrides: { 'POST /api/chat': { status: 500, body: {} } } });
      await h.sendChat(ctx.driver, 'first');
      await waitLast(SERVER_ERROR_REPLY);
      await ctx.driver.executeScript("delete window.__overrides['POST /api/chat'];");
      await sendAndWait('second');
    });

    it('does not show an error toast for chat failures', async function () {
      await openChatPage({ overrides: { 'POST /api/chat': { status: 500, body: {} } } });
      await h.sendChat(ctx.driver, 'break it');
      await waitLast(SERVER_ERROR_REPLY);
      await h.assertNoToast(ctx.driver, assert, 200);
    });
  });
});
