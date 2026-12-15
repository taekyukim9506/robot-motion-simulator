const { test, expect } = require("@playwright/test");

// Open the arm panel with a signed-in test account.
// Only the API is mocked. The page loads the real parser and animation code.
async function openArmSequence(page) {
    const saved = [];

    await page.route("**/api/auth/session", route => route.fulfill({
        json: {
            username: "test",
            email: "test@example.com",
            csrfToken: "arm-sequence-test-token"
        }
    }));

    await page.route("**/api/arm/history", route =>
        route.fulfill({ json: saved })
    );

    await page.route("**/api/arm/move", route => {
        const command = route.request().postDataJSON();
        const movement = { id: saved.length + 1, ...command };
        saved.push(movement);
        return route.fulfill({ status: 201, json: movement });
    });

    await page.route("**/api/arm/history/*/complete", route =>
        route.fulfill({ status: 204 })
    );

    await page.goto("/");
    await page.locator("#launch-arm-btn").click();
    await expect(page.locator("#arm-sequence-run")).toBeVisible();

    return saved;
}

test("runs two arm movements in order with a gap after arrival", async ({ page }) => {
    const saved = await openArmSequence(page);

    // Control time so the test can check the gap without a real-time delay.
    await page.clock.install({ time: new Date("2030-01-01T10:00:00Z") });
    await page.clock.pauseAt(new Date("2030-01-01T10:01:00Z"));

    await page.locator("#arm-sequence").fill("30,0,0,30\n30,30,0,30");
    await page.locator("#arm-sequence-run").click();
    await expect(page.locator("#arm-message")).toHaveText("Movement accepted.");

    // The first movement takes 1 second. At 1.4 seconds it has arrived,
    // but the second command must still be waiting.
    await page.clock.runFor(1400);
    await expect(page.locator("#arm-current-roll")).toHaveText("30");
    await expect(page.locator("#arm-current-pitch")).toHaveText("0");
    expect(saved).toHaveLength(1);

    // Advance past the gap and wait for the second command to be accepted.
    await page.clock.runFor(250);
    await expect(page.locator("#arm-sequence-status"))
        .toHaveText("Running movement 2 of 2.");
    await expect.poll(() => saved.length).toBe(2);

    // The response starts the animation. Wait for the pause control to
    // become available before advancing the browser clock again.
    await expect(page.locator("#arm-pause")).toBeEnabled();
    await page.clock.runFor(1200);

    await expect(page.locator("#arm-sequence-status"))
        .toHaveText("Sequence complete: 2 movements.");
    await expect(page.locator("#arm-current-pitch")).toHaveText("30");
    await expect(page.locator("#arm-history-list li")).toHaveCount(2);

    expect(saved).toEqual([
        { id: 1, roll: 30, pitch: 0, yaw: 0, speed: 30 },
        { id: 2, roll: 30, pitch: 30, yaw: 0, speed: 30 }
    ]);
});

test("rejects an invalid second line before sending the first movement", async ({ page }) => {
    const saved = await openArmSequence(page);

    await page.locator("#arm-sequence").fill("30,0,0,30\n30,90,0,30");
    await page.locator("#arm-sequence-run").click();

    await expect(page.locator("#arm-sequence-status"))
        .toHaveText("Line 2: pitch must be between -75 and 75.");
    expect(saved).toHaveLength(0);
    await expect(page.locator("#arm-current-roll")).toHaveText("0");
});