const { test, expect } = require("@playwright/test");

// Open the mobile simulator with a signed-in test account.
test.beforeEach(async ({ page }) => {
    await page.route("**/api/auth/session", async (route) => {
        await route.fulfill({
            status: 200,
            json: {
                username: "mobileuser",
                email: "mobileuser@example.com",
                csrfToken: "mobile-browser-test-token"
            }
        });
    });

    await page.goto("/");
    await expect(page.locator("#user-greeting")).toHaveText("Hello, mobileuser!");
    await page.locator("#launch-mobile-btn").click();
    await expect(page.locator("#mobile-screen")).toBeVisible();
});

// Enter the target coordinates and speed through the movement form.
async function fillMovement(page, x, y, speed) {
    await page.locator("#mobile-x").fill(String(x));
    await page.locator("#mobile-y").fill(String(y));
    await page.locator("#mobile-speed").fill(String(speed));
}

// Read the coordinate below the grid and check that it contains a value.
async function readCoordinate(page, axis) {
    const text = await page.locator(`#mobile-current-${axis}`).innerText();
    expect(text.trim()).not.toBe("");
    return Number(text);
}

// Return the accepted command in the same format as the mobile controller.
async function acceptMobileCommands(page) {
    await page.route("**/api/mobile/move", async (route) => {
        const command = route.request().postDataJSON();
        expect(route.request().headers()["x-csrf-token"])
                .toBe("mobile-browser-test-token");

        await route.fulfill({
            status: 201,
            json: { id: 1, ...command }
        });
    });
}

// Pause the browser clock so each test can check a specific point in the drive.
async function prepareDrivingClock(page) {
    await page.clock.install({
        time: new Date("2030-01-01T00:00:00Z")
    });
    await page.clock.pauseAt(new Date("2030-01-01T00:01:00Z"));
}

// A target directly ahead needs no steering.
// Five grid units at two units per second should take 2.5 seconds.
test("drives straight ahead at the requested speed", async ({ page }) => {
    await acceptMobileCommands(page);
    await fillMovement(page, 5, 0, 2);
    await prepareDrivingClock(page);

    const moveButton = page.getByRole("button", {
        name: "Move Robot",
        exact: true
    });

    await moveButton.click();
    await expect(page.locator("#mobile-message")).toHaveText("Movement accepted.");

    await page.clock.runFor(1250);
    expect(await readCoordinate(page, "x")).toBeCloseTo(2.5, 1);
    expect(await readCoordinate(page, "y")).toBe(0);

    await page.clock.runFor(1300);
    expect(await readCoordinate(page, "x")).toBe(5);
    expect(await readCoordinate(page, "y")).toBe(0);
    await expect(moveButton).toBeEnabled();
});

// The car starts facing right. To reach a target above it, the rear axle
// must first move to the right while the front wheels steer it into the turn.
// A target behind the car should make it turn around before driving forward.
test("turns around before driving to a target behind it", async ({ page }) => {
    await acceptMobileCommands(page);
    await fillMovement(page, -5, 0, 2);
    await prepareDrivingClock(page);

    const moveButton = page.getByRole("button", {
        name: "Move Robot",
        exact: true
    });

    await moveButton.click();
    await expect(page.locator("#mobile-message")).toHaveText("Movement accepted.");

    // The car starts facing right. After 0.2 seconds, it is still turning
    // and the target is still behind it, so its centre stays at the origin.
    await page.clock.runFor(200);
    expect(await readCoordinate(page, "x")).toBe(0);
    expect(await readCoordinate(page, "y")).toBe(0);
    await expect(moveButton).toBeDisabled();

    // Once it faces towards the target, the car should start moving left.
    await page.clock.runFor(600);
    expect(await readCoordinate(page, "x")).toBeLessThan(-0.1);

    // The car should finish at the entered position and accept another command.
    await page.clock.runFor(4000);
    expect(await readCoordinate(page, "x")).toBe(-5);
    expect(await readCoordinate(page, "y")).toBe(0);
    await expect(moveButton).toBeEnabled();
});

// Show the server error and keep the car still when the command is rejected.
test("keeps the current position when the server rejects a command", async ({ page }) => {
    await page.route("**/api/mobile/move", async (route) => {
        await route.fulfill({
            status: 400,
            json: { message: "Movement rejected." }
        });
    });

    await fillMovement(page, -2.5, 4.75, 3);
    await page.getByRole("button", { name: "Move Robot", exact: true }).click();

    await expect(page.locator("#mobile-message")).toHaveText(
        "Movement request failed (400): Movement rejected."
    );

    expect(await readCoordinate(page, "x")).toBe(0);
    expect(await readCoordinate(page, "y")).toBe(0);
    await expect(page.locator("#mobile-x")).toHaveValue("-2.5");
});

// Catch a speed of zero in the form before it reaches the server.
test("rejects zero speed before sending a command", async ({ page }) => {
    let requestCount = 0;

    await page.route("**/api/mobile/move", async (route) => {
        requestCount++;
        await route.fulfill({
            status: 400,
            json: { message: "Unexpected request." }
        });
    });

    await fillMovement(page, 3, 4, 0);
    await page.getByRole("button", { name: "Move Robot", exact: true }).click();

    await expect(page.locator("#mobile-message")).toHaveText(
        "Speed must be greater than zero."
    );
    expect(requestCount).toBe(0);
});

// Zoom and pan change the view. Recentring brings the car back to the middle.
test("zooms, pans and recentres the grid", async ({ page }) => {
    const grid = page.locator("#mobile-grid");
    const panel = page.locator("#mobile-screen");

    await expect(grid).toBeVisible();
    await grid.scrollIntoViewIfNeeded();

    const originalView = await grid.screenshot();
    await panel.getByRole("button", { name: "Zoom in", exact: true }).click();

    await expect.poll(async () => {
        return (await grid.screenshot()).equals(originalView);
    }).toBe(false);

    const zoomedView = await grid.screenshot();

    // Drag from the centre so the pointer stays inside the grid.
    const box = await grid.boundingBox();
    const centreX = box.x + box.width / 2;
    const centreY = box.y + box.height / 2;

    await page.mouse.move(centreX, centreY);
    await page.mouse.down();
    await page.mouse.move(centreX + 60, centreY + 35, { steps: 5 });
    await page.mouse.up();

    await expect.poll(async () => {
        return (await grid.screenshot()).equals(zoomedView);
    }).toBe(false);

    // Recentring should keep the zoom level and leave the car at the origin.
    await panel.getByRole("button", { name: "Recenter", exact: true }).click();

    await expect.poll(async () => {
        return (await grid.screenshot()).equals(zoomedView);
    }).toBe(true);

    expect(await readCoordinate(page, "x")).toBe(0);
    expect(await readCoordinate(page, "y")).toBe(0);
});