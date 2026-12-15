const { test, expect } = require("@playwright/test");

// Open the mobile panel with an empty history for a signed-in test user.
// The browser uses the real waypoint parser, controls and car animation.
async function openMobilePath(page) {
    const saved = [];

    await page.route("**/api/auth/session", route =>
        route.fulfill({
            json: {
                username: "test",
                email: "test@example.com",
                csrfToken: "mobile-path-test-token"
            }
        })
    );

    await page.route("**/api/mobile/history", route =>
        route.fulfill({ json: saved })
    );

    await page.route("**/api/mobile/move", route => {
        const command = route.request().postDataJSON();
        const movement = { id: saved.length + 1, ...command };
        saved.push(movement);
        return route.fulfill({ status: 201, json: movement });
    });

    // Record the finish time on the same row, as the real backend does.
    await page.route("**/api/mobile/history/*/complete", route => {
        const id = Number(route.request().url().split("/").at(-2));
        const movement = saved.find(item => item.id === id);

        if (!movement) return route.fulfill({ status: 404 });

        movement.durationSeconds = route.request().postDataJSON().durationSeconds;
        return route.fulfill({ status: 204 });
    });

    await page.goto("/");
    await page.locator("#launch-mobile-btn").click();
    await expect(page.locator("#mobile-path-run")).toBeVisible();

    return saved;
}

test("drives to two waypoints in order and waits between them", async ({ page }) => {
    const saved = await openMobilePath(page);

    // Advance the animation clock ourselves so we can inspect the gap.
    await page.clock.install({ time: new Date("2030-01-01T10:00:00Z") });
    await page.clock.pauseAt(new Date("2030-01-01T10:01:00Z"));

    await page.locator("#mobile-path").fill("4,0,2\n4,3,2");
    await page.locator("#mobile-path-run").click();
    await expect(page.locator("#mobile-message")).toHaveText("Movement accepted.");

    // The car reaches (4, 0) in about two seconds. At 2.2 seconds,
    // it should be at the first target and still waiting to send waypoint 2.
    await page.clock.runFor(2200);
    await expect(page.locator("#mobile-current-x")).toHaveText("4");
    await expect(page.locator("#mobile-current-y")).toHaveText("0");
    expect(saved).toHaveLength(1);

    // Once the gap ends, the second waypoint should start.
    await page.clock.runFor(500);
    await expect.poll(() => saved.length).toBe(2);

    // Wait until the second response has actually started the car animation.
    const pauseButton = page.locator("#mobile-screen")
        .getByRole("button", { name: "Pause", exact: true });
    await expect(pauseButton).toBeEnabled();

    await page.clock.runFor(4000);
    await expect(page.locator("#mobile-path-status"))
        .toHaveText("Path complete: 2 waypoints.");
    await expect(page.locator("#mobile-current-x")).toHaveText("4");
    await expect(page.locator("#mobile-current-y")).toHaveText("3");

    // Commands are sent oldest first, but the history displays newest first.
    expect(saved.map(({ x, y, speed }) => [x, y, speed])).toEqual([
        [4, 0, 2],
        [4, 3, 2]
    ]);

    const rows = page.locator("#mobile-history-list li");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("X: 4 | Y: 3 | Speed: 2");
    await expect(rows.nth(1)).toContainText("X: 4 | Y: 0 | Speed: 2");
});

test("rejects an invalid second waypoint before sending the first", async ({ page }) => {
    const saved = await openMobilePath(page);

    await page.locator("#mobile-path").fill("4,0,2\n4,3,0");
    await page.locator("#mobile-path-run").click();

    await expect(page.locator("#mobile-path-status"))
        .toHaveText("Line 2: speed must be greater than zero.");

    expect(saved).toHaveLength(0);
    await expect(page.locator("#mobile-history-list li")).toHaveCount(0);
    await expect(page.locator("#mobile-current-x")).toHaveText("0");
    await expect(page.locator("#mobile-current-y")).toHaveText("0");
});