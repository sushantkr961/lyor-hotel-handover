import { expect, test, type Page } from "@playwright/test";

const PRACTICE = [
  "15:47 | Dev (QA) | P71: the bathroom door in room 305 will not open from inside. Block 305 for guest handover.",
  "15:50 | Ajay (installer) | I have adjusted the door in 305. It opens now. Can the front desk issue keys?",
].join("\n");

const list = (page: Page) => page.getByTestId("client-list");

async function resetViaApi(page: Page) {
  const res = await page.request.post("/api/reset");
  expect(res.ok()).toBeTruthy();
}

async function readMessages(page: Page, text: string) {
  await page.getByTestId("paste-box").fill(text);
  await page.getByRole("button", { name: "Read messages" }).click();
  await expect(page.getByRole("heading", { name: "Check before applying" })).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await resetViaApi(page);
  await page.goto("/");
});

test("opens on the 3:45 pm board", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Opening day handover" })).toBeVisible();
  await expect(page.getByText("Records up to")).toContainText("3:45 pm");
  await expect(list(page)).toHaveText("301, 303, 305");
  for (const n of [301, 303, 305]) await expect(page.getByRole("button", { name: new RegExp(`^Room ${n}, ready to send`) })).toBeVisible();
  for (const n of [302, 304, 306, 307]) await expect(page.getByRole("button", { name: new RegExp(`^Room ${n}, held`) })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Room 308, not in tonight's scope/ })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/01-initial.png", fullPage: true });
});

test("explains a held room with who and what releases it, and shows the original evidence", async ({ page }) => {
  await page.getByRole("button", { name: /^Room 302/ }).click();
  const detail = page.getByRole("region", { name: "Room 302" });
  await expect(detail.getByText("Blocking defect B42 open: Door closer has failed")).toBeVisible();
  await expect(detail.getByText("Dev (QA lead)").first()).toBeVisible();
  await expect(detail.getByText("Dev releases B42")).toBeVisible();
  // Ajay's message is shown as not counting
  await expect(detail.getByText(/only Dev \(QA lead\) can release/)).toBeVisible();
  // open the defects condition to see the chat line it rests on
  await detail.getByRole("button", { name: /No open blocking defects/ }).click();
  await expect(detail.getByText("14:40 | Dev (QA) | B42: room 302 door closer has failed. Blocking for guest handover.")).toBeVisible();
});

test("305 shows the later PASS inspection with its CSV row", async ({ page }) => {
  await page.getByRole("button", { name: /^Room 305/ }).click();
  const detail = page.getByRole("region", { name: "Room 305" });
  await expect(detail.getByText("Q05B at 15:12: PASS")).toBeVisible();
  await detail.getByRole("button", { name: /Latest QA inspection is a pass/ }).click();
  await expect(detail.getByText("Q05B,305,2027-02-09 15:12,PASS")).toBeVisible();
  await expect(detail.getByText("Inspection_export.csv, row 6")).toBeVisible();
});

test("practice lines: review, see the effect, apply, then replay safely", async ({ page }) => {
  await readMessages(page, PRACTICE);
  const lines = page.getByTestId("review-line");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Blocking defect P71 in 305");
  await expect(lines.nth(0)).toContainText("Effect");
  await expect(lines.nth(1)).toContainText("Says the defect is fixed (305)");
  await expect(page.getByTestId("overall-diff")).toContainText("Removed 305");
  await page.screenshot({ path: "test-results/screens/02-review.png", fullPage: true });

  await page.getByTestId("apply-button").click();
  await expect(list(page)).toHaveText("301, 303");
  await expect(page.getByText("Applied 2 messages")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Room 305, held/ })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/03-applied.png", fullPage: true });

  // replay
  await readMessages(page, PRACTICE);
  await expect(page.getByText(/Already applied at/)).toHaveCount(2);
  await expect(page.getByTestId("apply-button")).toBeDisabled();
  await expect(page.getByText("Nothing new to apply.")).toBeVisible();
});

test("manager corrects a misreading before applying", async ({ page }) => {
  // The keyword reader takes "sorted" as a defect release; Meera actually means the kit is complete.
  await readMessages(page, "16:06 | Meera (site stores) | 304 sorted, lamp is in the room");
  const line = page.getByTestId("review-line").first();
  await expect(page.getByTestId("overall-diff")).toContainText("No change to the list.");

  await line.getByRole("button", { name: "Correct this reading" }).click();
  await line.getByLabel("What happened").click();
  await page.getByRole("option", { name: "Confirms kit receipt" }).click();
  // kit status is required now: apply is blocked until it's chosen
  await expect(page.getByTestId("apply-button")).toBeDisabled();
  await expect(page.getByText("Fix the highlighted fields first.")).toBeVisible();
  await line.getByLabel("Kit").click();
  await page.getByRole("option", { name: "Full kit received" }).click();
  await expect(line.getByText("You corrected this reading.")).toBeVisible();
  await expect(page.getByTestId("overall-diff")).toContainText("Added 304");
  await page.screenshot({ path: "test-results/screens/04-correction.png", fullPage: true });

  await page.getByTestId("apply-button").click();
  await expect(list(page)).toHaveText("301, 303, 304, 305");
  await expect(page.getByText("corrected by manager")).toBeVisible();
});

test("excluding a line removes it from the preview and from what's applied", async ({ page }) => {
  await readMessages(page, PRACTICE);
  await page.getByTestId("review-line").first().getByLabel("Apply this message").click();
  await expect(page.getByTestId("overall-diff")).toContainText("No change to the list.");
  await expect(page.getByTestId("apply-button")).toHaveText("Apply 1 message");
  await page.getByTestId("apply-button").click();
  await expect(list(page)).toHaveText("301, 303, 305");
});

test("bad lines are reported, good lines still read", async ({ page }) => {
  await readMessages(page, "this is not a chat line\n16:10 | Dev (QA) | B42 cleared, door closer replaced");
  await expect(page.getByRole("alert").filter({ hasText: "Some lines" })).toContainText("Line 1 isn't in the site chat format");
  await expect(page.getByTestId("review-line")).toHaveCount(1);
  await expect(page.getByTestId("overall-diff")).toContainText("Added 302");
});

test("discard leaves the board untouched", async ({ page }) => {
  await readMessages(page, PRACTICE);
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByTestId("paste-box")).toBeVisible();
  await expect(list(page)).toHaveText("301, 303, 305");
});

test("a stale preview asks the manager to read again", async ({ page }) => {
  await readMessages(page, PRACTICE);
  await resetViaApi(page); // someone else resets meanwhile
  await page.getByTestId("apply-button").click();
  await expect(page.getByText(/records changed after you read these messages/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Read again" })).toBeVisible();
  await page.getByRole("button", { name: "Read again" }).click();
  await expect(page.getByTestId("apply-button")).toBeEnabled();
  await page.getByTestId("apply-button").click();
  await expect(list(page)).toHaveText("301, 303");
});

test("reset asks for confirmation and restores 3:45 pm", async ({ page }) => {
  await readMessages(page, PRACTICE);
  await page.getByTestId("apply-button").click();
  await expect(list(page)).toHaveText("301, 303");
  await page.getByRole("button", { name: "Reset to 3:45 pm" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Reset the demo to 3:45 pm?");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(list(page)).toHaveText("301, 303");
  await page.getByRole("button", { name: "Reset to 3:45 pm" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to 3:45 pm" }).click();
  await expect(list(page)).toHaveText("301, 303, 305");
  await expect(page.getByText("Demo reset to 3:45 pm")).toBeVisible();
});

test("copy and download the client list", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy list" }).click();
  await expect(page.getByText("Copied 3 rooms")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("301, 303, 305");

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Download with reasons/ }).click()]);
  expect(download.suggestedFilename()).toBe("lyor-handover-1545.txt");
});

test("Ctrl+Enter reads messages; keyboard can reach and open room tags", async ({ page }) => {
  await page.getByTestId("paste-box").fill(PRACTICE);
  await page.getByTestId("paste-box").press("Control+Enter");
  await expect(page.getByRole("heading", { name: "Check before applying" })).toBeVisible();
  await page.getByRole("button", { name: "Discard" }).click();

  await page.getByRole("button", { name: /^Room 304/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Room 304" })).toContainText("Kit is partial: Bedside lamp outstanding");
});

test("a change made in another tab shows up without reloading", async ({ page, browser }) => {
  const other = await browser.newPage();
  await other.goto("/");
  await readMessages(other, "16:20 | Dev (QA) | B42 released, closer replaced and checked");
  await other.getByTestId("apply-button").click();
  await expect(other.getByTestId("client-list")).toHaveText("301, 302, 303, 305");
  await other.close();
  // the first tab polls every 15 s
  await expect(list(page)).toHaveText("301, 302, 303, 305", { timeout: 20_000 });
});

test("no console errors on load and during a full flow", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.reload();
  await readMessages(page, PRACTICE);
  await page.getByTestId("apply-button").click();
  await expect(list(page)).toHaveText("301, 303");
  expect(errors).toEqual([]);
});
