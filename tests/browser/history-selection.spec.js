const { test, expect } = require("@playwright/test");

test("selects one history row per robot and remembers it when switching panels", async ({ page }) => {
    await page.route("**/api/auth/session", route => route.fulfill({
        json: {
            username: "test",
            email: "test@example.com",
            csrfToken: "selection-test-token"
        }
    }));

    await page.route("**/api/arm/history", route => route.fulfill({
        json: [
            { id: 1, roll: 10, pitch: 0, yaw: 0, speed: 15 },
            { id: 2, roll: 30, pitch: 0, yaw: 0, speed: 15 }
        ]
    }));

    await page.route("**/api/mobile/history", route => route.fulfill({
        json: [{ id: 1, x: 5, y: 0, speed: 2 }]
    }));

    await page.goto("/");
    await page.locator("#launch-arm-btn").click();

    // Select the newest arm command, then switch to the older one.
    const armList = page.locator("#arm-history-list");
    const newest = armList.getByRole("button", { name: /Roll: 30°/ });
    const older = armList.getByRole("button", { name: /Roll: 10°/ });

    await newest.click();
    await expect(newest).toHaveAttribute("aria-pressed", "true");

    await older.click();
    await expect(older).toHaveAttribute("aria-pressed", "true");
    await expect(newest).toHaveAttribute("aria-pressed", "false");

    // Select a mobile command, then reopen the arm panel.
    await page.locator('#arm-screen [data-screen="home-screen"]').click();
    await page.locator("#launch-mobile-btn").click();

    const mobileRow = page.locator("#mobile-history-list").getByRole("button");
    await mobileRow.click();
    await expect(mobileRow).toHaveAttribute("aria-pressed", "true");

    await page.locator('#mobile-screen [data-screen="home-screen"]').click();
    await page.locator("#launch-arm-btn").click();
    await expect(older).toHaveAttribute("aria-pressed", "true");
    await expect(newest).toHaveAttribute("aria-pressed", "false");
});

for (const robot of ["arm", "mobile"]) {
    test(`${robot} replays a saved target without writing to history`, async ({ page }) => {
        const arm = robot === "arm";
        const move = arm
            ? { id: 1, roll: 30, pitch: 0, yaw: 0, speed: 60, durationSeconds: 4 }
            : { id: 1, x: 2, y: 0, speed: 4, durationSeconds: 4 };

        const writes = [];

        await page.route("**/api/auth/session", route => route.fulfill({
            json: {
                username: "test",
                email: "test@example.com",
                csrfToken: "replay-test-token"
            }
        }));

        await page.route(`**/api/${robot}/**`, route => {
            const request = route.request();

            if (request.method() === "GET" &&
                new URL(request.url()).pathname === `/api/${robot}/history`) {
                return route.fulfill({ json: [move] });
            }

            writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
            return route.fulfill({ status: 400, json: { message: "Unexpected request" } });
        });

        await page.goto("/");
        await page.locator(`#launch-${robot}-btn`).click();

        const rows = page.locator(`#${robot}-history-list li`);
        await expect(rows).toHaveCount(1);
        const originalText = await rows.first().innerText();

        await rows.first().getByRole("button").click();
        await page.locator(`#${robot}-replay`).click();

        // Wait for arrival, not just for the replay button click.
        const position = page.locator(arm ? "#arm-current-roll" : "#mobile-current-x");
        await expect(position).toHaveText(arm ? "30" : "2");
        await expect(page.locator(`#${robot}-form button[type="submit"]`)).toBeEnabled();

        await expect(rows).toHaveText([originalText]);
        expect(writes).toEqual([]);
    });
}

for (const robot of ["arm", "mobile"]) {
    test(`clearing ${robot} history leaves the other robot's history untouched`, async ({ page }) => {
        const other = robot === "arm" ? "mobile" : "arm";
        const token = "clear-history-test-token";
        const deleteRequests = [];

        const histories = {
            arm: [{ id: 1, roll: 30, pitch: 0, yaw: 0, speed: 15 }],
            mobile: [{ id: 1, x: 5, y: 0, speed: 2 }]
        };

        await page.route("**/api/auth/session", route => route.fulfill({
            json: {
                username: "test",
                email: "test@example.com",
                csrfToken: token
            }
        }));

        // Keep separate histories so the test can detect a wrong delete request.
        for (const name of ["arm", "mobile"]) {
            await page.route(`**/api/${name}/history`, async route => {
                const request = route.request();

                if (request.method() === "GET") {
                    return route.fulfill({ json: histories[name] });
                }

                if (request.method() === "DELETE") {
                    deleteRequests.push({
                        robot: name,
                        token: request.headers()["x-csrf-token"]
                    });
                    histories[name] = [];
                    return route.fulfill({ status: 204 });
                }

                return route.fulfill({ status: 405 });
            });
        }

        await page.goto("/");
        await page.locator(`#launch-${robot}-btn`).click();

        const rows = page.locator(`#${robot}-history-list li`);
        const clearButton = page.locator(`#${robot}-clear-history`);
        await expect(rows).toHaveCount(1);

        // Cancel: keep the row and send no delete request.
        page.once("dialog", dialog => dialog.dismiss());
        await clearButton.click();
        await expect(rows).toHaveCount(1);
        expect(deleteRequests).toEqual([]);

        // Confirm: delete once, using this robot's endpoint and session token.
        page.once("dialog", dialog => dialog.accept());
        await clearButton.click();
        await expect(rows).toHaveCount(0);
        await expect(page.locator(`#${robot}-history-status`))
            .toHaveText(`No saved ${robot} commands yet.`);
        expect(deleteRequests).toEqual([{ robot, token }]);

        // Reopen both panels after a refresh and check their saved state.
        await page.reload();
        await page.locator(`#launch-${robot}-btn`).click();
        await expect(page.locator(`#${robot}-history-status`))
            .toHaveText(`No saved ${robot} commands yet.`);

        await page.locator(`#${robot}-screen [data-screen="home-screen"]`).click();
        await page.locator(`#launch-${other}-btn`).click();
        await expect(page.locator(`#${other}-history-list li`)).toHaveCount(1);
    });
}