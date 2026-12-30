const { By, until } = require('selenium-webdriver');
const BasePage = require('./BasePage');

class DeckListPage extends BasePage {
  constructor(driver) {
    super(driver);
    this.listContent = By.css('.list-content');
    this.deckGrid = By.css('.deck-grid');
    this.emptyState = By.css('.empty-state');
    this.deckCards = By.css('.deck-card');
    this.createBtn = By.css('.create-btn');
    this.backBtn = By.css('.back-btn');
    this.modal = By.css('.modal-overlay');
    this.cancelBtn = By.css('.cancel-btn');
  }

  async navigate() {
    await super.navigate('/deck');
  }

  async getDeckCards() {
    return this.driver.findElements(this.deckCards);
  }

  async openCreateModal() {
    await this.click(this.createBtn);
    await this.waitForVisible(this.modal);
  }

  async closeModal() {
    await this.click(this.cancelBtn);
    await this.waitForUrlNotToContain('/deck/new', 1000).catch(() => {});
  }

  async clickFirstDeck() {
    const cards = await this.getDeckCards();
    if (cards.length === 0) throw new Error('No decks on the deck list page');
    await cards[0].click();
  }

  /** Fills the open import window and sends it. The one place that knows which component it is. */
  async submitImport(name, text, format = null) {
    await this.driver.executeScript(
      `
      const comp = ng.getComponent(document.querySelector('app-deck-import-dialog'));
      comp.importName = arguments[0];
      comp.importText = arguments[1];
      comp.importFormat = arguments[2];
      ng.applyChanges(comp);
      comp.submitImport();
    `,
      name,
      text,
      format,
    );
  }

  // A clean import goes straight to the deck. With issues, the dialog holds its id.
  async importedDeckId() {
    return this.driver.wait(async () => {
      const url = await this.driver.getCurrentUrl();
      const match = url.match(/\/deck\/([0-9a-f-]{36})/);
      if (match) return match[1];
      return this.driver.executeScript(`
        const el = document.querySelector('app-deck-import-dialog');
        const comp = el && ng.getComponent(el);
        if (comp?.importState === 'error') throw new Error(comp.importError);
        return comp?.importResult?.deck.id || null;
      `);
    }, 30000, 'Import did not complete');
  }

  async createCommanderDeck(name) {
    await this.openCreateModal();
    // Wait for form content to be fully rendered before interacting
    const formatButton = await this.waitForVisible(By.css('app-deck-format-picker .asm-btn'), 5000);
    await this.type(By.css('.modal .form-input'), name);
    // Open the dropdown and take Commander; clicks go through JS to bypass any overlay.
    await this.driver.executeScript('arguments[0].click()', formatButton);
    const commander = await this.driver.wait(
      until.elementLocated(By.css('.asm-menu [role="option"]:nth-child(2)')),
      3000,
    );
    await this.driver.executeScript('arguments[0].click()', commander);
    await this.driver.wait(
      async () => (await formatButton.getText()).includes('Commander'),
      3000,
      'Commander was not chosen',
    );
    await this.click(By.css('.modal .submit-btn'));

    // Modal closes immediately; wait for the new deck card to appear then click it
    await this.driver.wait(
      until.elementLocated(By.css('.deck-card')),
      8000,
      'Deck card did not appear after creation',
    );
    const cards = await this.driver.findElements(By.css('.deck-card'));
    for (const card of cards) {
      const nameEls = await card.findElements(By.css('.deck-name'));
      if (nameEls.length === 0) continue;
      const text = await nameEls[0].getText();
      if (text.trim() === name) {
        await card.click();
        await this.waitForUrlToContain('/deck/', 5000);
        return;
      }
    }
    throw new Error(`Could not find deck "${name}" in list after creation`);
  }

  async deleteDeckByName(name) {
    await this.navigate();
    await this.waitForVisible(this.listContent);
    const cards = await this.driver.findElements(this.deckCards);
    for (const card of cards) {
      const nameEls = await card.findElements(By.css('.deck-name'));
      if (nameEls.length === 0) continue;
      const text = await nameEls[0].getText();
      if (text.trim() === name) {
        const menuBtn = await card.findElement(By.css('.menu-btn'));
        await menuBtn.click();
        await this.driver.wait(until.elementLocated(By.css('.menu-item-danger')), 3000);
        await this.click(By.css('.menu-item-danger'));
        // Delete only asks; the deck goes when the confirmation is accepted (#157).
        await this.driver.wait(
          until.elementLocated(By.css('app-confirm-dialog .confirm-ok')),
          3000,
        );
        await this.click(By.css('app-confirm-dialog .confirm-ok'));
        await this.driver.wait(until.stalenessOf(card), 5000);
        return true;
      }
    }
    return false;
  }
}

module.exports = DeckListPage;
