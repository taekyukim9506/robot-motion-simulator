"use strict";

// Store all screens so only one is visible at a time.
const screens = [
    document.getElementById("home-screen"),
    document.getElementById("arm-screen"),
    document.getElementById("mobile-screen"),
    document.getElementById("login-screen"),
    document.getElementById("signup-screen"),
    document.getElementById("recovery-screen")
];

// Keep account state in memory and restore it from the backend.
let currentAccount = null;
let activeArmSequence = null;
let sessionReady = false;

// Keep one scene and the latest accepted pose for the current account.
let armScene = null;
let armSceneLoading = null;
let currentArmPose = { roll: 0, pitch: 0, yaw: 0 };

const protectedScreens = new Set([
    "arm-screen",
    "mobile-screen"
]);

// Show one screen and direct unauthenticated visitors to login.
function showScreen(screenId) {
    let targetId = screenId;

    if (protectedScreens.has(targetId) && !currentAccount) {
        targetId = "login-screen";
    }

    const selectedScreen = screens.find(
        (screen) => screen.id === targetId
    );

    if (!selectedScreen) {
        return;
    }

    screens.forEach((screen) => {
        screen.hidden = screen !== selectedScreen;
    });

    // Create or resize the 3D view after the arm screen becomes visible.
    if (targetId === "arm-screen") {
        void showArmScene();
        void loadArmHistory();
    }

    if (targetId === "mobile-screen") {
        void loadMobileHistory();
    }

    // Move keyboard focus to the heading of the selected screen.
    const heading = selectedScreen.querySelector("h1");

    if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
    }

    window.scrollTo(0, 0);
}

// Wait for the startup session check before opening a robot panel.
async function navigateToScreen(screenId) {
    if (protectedScreens.has(screenId) && !sessionReady) {
        await sessionStartup;
    }

    showScreen(screenId);
}

// Open the arm panel through the account check.
document.getElementById("launch-arm-btn").addEventListener("click", () => {
    void navigateToScreen("arm-screen");
});

// Open the mobile panel through the account check.
document.getElementById("launch-mobile-btn").addEventListener("click", () => {
    void navigateToScreen("mobile-screen");
});

// Read navigation targets from the buttons in the HTML.
document.querySelectorAll("[data-screen]").forEach((button) => {
    button.addEventListener("click", () => {
        void navigateToScreen(button.dataset.screen);
    });
});

// Store the signup form and feedback elements.
const signupForm = document.getElementById("signup-form");
const signupMessage = document.getElementById("signup-message");
const signupSubmitButton = signupForm.querySelector(
    'button[type="submit"]'
);

let signupInProgress = false;

// Display signup feedback safely as plain text.
function showSignupMessage(message, isSuccess = false) {
    signupMessage.textContent = message;
    signupMessage.classList.remove(
        "form-message--success",
        "form-message--error"
    );

    signupMessage.classList.add(
        isSuccess
            ? "form-message--success"
            : "form-message--error"
    );

    signupMessage.hidden = false;
}

// Remove feedback from the previous registration attempt.
function clearSignupMessage() {
    signupMessage.textContent = "";
    signupMessage.hidden = true;

    signupMessage.classList.remove(
        "form-message--success",
        "form-message--error"
    );
}

// Update the form while the registration request is running.
function setSignupBusy(isBusy) {
    signupInProgress = isBusy;
    signupSubmitButton.disabled = isBusy;

    signupSubmitButton.textContent = isBusy
        ? "Creating Account..."
        : "Create Account";

    signupForm.setAttribute("aria-busy", String(isBusy));
}

// Validate signup details and send them to the backend.
async function handleSignupSubmit(event) {
    event.preventDefault();

    if (signupInProgress) {
        return;
    }

    clearSignupMessage();

    // Remove surrounding spaces from identifiers, but preserve passwords.
    const username = document
        .getElementById("signup-username")
        .value.trim();

    const email = document
        .getElementById("signup-email")
        .value.trim();

    const password = document
        .getElementById("signup-password")
        .value;

    const confirmPassword = document
        .getElementById("signup-confirm-password")
        .value;

    if (username.length === 0) {
        showSignupMessage("Please enter a username.");
        return;
    }

    // Reject different passwords before sending the registration request.
    if (password !== confirmPassword) {
        showSignupMessage("Passwords do not match.");
        return;
    }

    setSignupBusy(true);

    try {
        const response = await fetch("/api/auth/register", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                username,
                email,
                password,
                confirmPassword
            })
        });

        // Allow for server responses that do not contain valid JSON.
        const result = await response.json().catch(() => ({}));

        const backendMessage =
            result &&
            typeof result.message === "string" &&
            result.message.trim().length > 0
                ? result.message
                : null;

        if (!response.ok) {
            showSignupMessage(
                backendMessage ||
                "Registration failed. Please try again."
            );
            return;
        }

        // Clear entered details after successful registration.
        signupForm.reset();

        showSignupMessage(
            backendMessage ||
            "Registration successful. Check your email to verify your account.",
            true
        );
    } catch (error) {
        showSignupMessage(
            "Unable to connect to the server. Please try again."
        );
    } finally {
        setSignupBusy(false);
    }
}

// Handle signup without reloading the page.
signupForm.addEventListener("submit", handleSignupSubmit);

// Store the login form and account controls.
const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("login-message");
const loginSubmitButton = loginForm.querySelector(
    'button[type="submit"]'
);

const userGreeting = document.getElementById("user-greeting");
const openLoginButton = document.getElementById("open-login-btn");
const logoutButton = document.getElementById("logout-btn");
const accountMessage = document.getElementById("account-message");

let loginInProgress = false;
let logoutInProgress = false;

// Display account feedback without interpreting it as HTML.
function showAccountFeedback(element, message) {
    element.textContent = message;
    element.hidden = false;
}

// Remove account feedback from an earlier request.
function clearAccountFeedback(element) {
    element.textContent = "";
    element.hidden = true;
}

// Update the greeting and available buttons from the current account.
function updateAccountControls() {
    const signedIn = currentAccount !== null;

    // Clear the previous account's displayed pose when signed out.
    if (!signedIn) {
        selectedHistoryId.arm = null;
        selectedHistoryId.mobile = null;
        resetArm();
        resetMobile();
        armHistoryList.replaceChildren();
        armHistoryStatus.textContent = "";
        mobileHistoryRequest++;
        mobileHistoryList.replaceChildren();
        mobileHistoryStatus.textContent = "";
    }

    userGreeting.hidden = !signedIn;
    logoutButton.hidden = !signedIn;
    openLoginButton.hidden = signedIn;

    userGreeting.textContent = signedIn
        ? `Hello, ${currentAccount.username}!`
        : "";
}

// Read JSON while allowing for an unexpected server response.
async function readAccountResponse(response) {
    return response.json().catch(() => ({}));
}

// Prefer the backend message when one is available.
function accountResponseMessage(result, fallback) {
    return result &&
        typeof result.message === "string" &&
        result.message.trim().length > 0
        ? result.message
        : fallback;
}

// Check that a response contains the account data needed by the page.
function isAccountResponse(result) {
    return result &&
        typeof result.username === "string" &&
        typeof result.email === "string" &&
        typeof result.csrfToken === "string" &&
        result.csrfToken.length > 0;
}

// Restore an existing server session when the page opens or refreshes.
async function restoreLoginSession() {
    try {
        const response = await fetch("/api/auth/session", {
            credentials: "same-origin",
            cache: "no-store"
        });

        if (response.status === 401) {
            currentAccount = null;
            return;
        }

        const result = await readAccountResponse(response);

        if (!response.ok || !isAccountResponse(result)) {
            throw new Error("Unable to restore the session.");
        }

        currentAccount = result;
    } catch (error) {
        // Keep robot access blocked if the session cannot be confirmed.
        currentAccount = null;

        showAccountFeedback(
            accountMessage,
            "Unable to check your session. Please try logging in."
        );
    } finally {
        sessionReady = true;
        updateAccountControls();
    }
}

// Submit login details and update the page after successful authentication.
async function handleLoginSubmit(event) {
    event.preventDefault();

    if (loginInProgress) {
        return;
    }

    loginInProgress = true;
    loginSubmitButton.disabled = true;
    loginSubmitButton.textContent = "Logging In...";
    loginForm.setAttribute("aria-busy", "true");

    clearAccountFeedback(loginMessage);

    try {
        // Prevent the startup response from overwriting a new login.
        await sessionStartup;

        const identifier = document
            .getElementById("login-username")
            .value.trim();

        const password = document
            .getElementById("login-password")
            .value;

        if (identifier.length === 0) {
            showAccountFeedback(
                loginMessage,
                "Enter your username or email."
            );
            return;
        }

        const response = await fetch("/api/auth/login", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                identifier,
                password
            })
        });

        const result = await readAccountResponse(response);

        if (!response.ok) {
            showAccountFeedback(
                loginMessage,
                accountResponseMessage(
                    result,
                    "Login failed. Please try again."
                )
            );
            return;
        }

        if (!isAccountResponse(result)) {
            showAccountFeedback(
                loginMessage,
                "The server returned an unexpected response. Please refresh the page."
            );
            return;
        }

        // Store the returned account details and clear entered credentials.
        currentAccount = result;
        loginForm.reset();
        clearAccountFeedback(accountMessage);
        updateAccountControls();
        showScreen("home-screen");
    } catch (error) {
        showAccountFeedback(
            loginMessage,
            "Unable to connect to the server. Please try again."
        );
    } finally {
        loginInProgress = false;
        loginSubmitButton.disabled = false;
        loginSubmitButton.textContent = "Log In";
        loginForm.setAttribute("aria-busy", "false");
    }
}

// Ask the backend to end the current session using its request token.
async function handleLogout() {
    if (logoutInProgress || !currentAccount) {
        return;
    }

    logoutInProgress = true;
    logoutButton.disabled = true;
    logoutButton.textContent = "Logging Out...";
    clearAccountFeedback(accountMessage);

    try {
        const response = await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "X-CSRF-Token": currentAccount.csrfToken
            }
        });

        // A 401 response means the server session has already ended.
        if (!response.ok && response.status !== 401) {
            const result = await readAccountResponse(response);

            showAccountFeedback(
                accountMessage,
                accountResponseMessage(
                    result,
                    "Logout failed. Please try again."
                )
            );
            return;
        }

        // Clear the signed-in view only after the server confirms logout.
        currentAccount = null;
        loginForm.reset();
        clearAccountFeedback(loginMessage);
        updateAccountControls();
        showScreen("login-screen");
    } catch (error) {
        showAccountFeedback(
            accountMessage,
            "Unable to log out. Check your connection and try again."
        );
    } finally {
        logoutInProgress = false;
        logoutButton.disabled = false;
        logoutButton.textContent = "Log Out";
    }
}

// Connect the account actions after all page elements are available.
loginForm.addEventListener("submit", handleLoginSubmit);
logoutButton.addEventListener("click", handleLogout);

// Remember the saved command ID, not its changing position in the list.
const selectedHistoryId = { arm: null, mobile: null };

// Turn the existing row text into a button without changing its number or time.
const historyCommands = new WeakMap();

function makeHistoryRowSelectable(row, robot, movement) {
    const movementId = movement.id;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "history-row-button";
    button.textContent = row.textContent;
    button.setAttribute(
        "aria-pressed",
        String(selectedHistoryId[robot] === movementId)
    );

    button.addEventListener("click", () => {
        selectedHistoryId[robot] = movementId;

        // Change only the buttons in this robot's list.
        const list = row.parentElement;
        for (const other of list.querySelectorAll(".history-row-button")) {
            other.setAttribute("aria-pressed", String(other === button));
        }
    });
    
    historyCommands.set(button, movement);
    row.replaceChildren(button);
}

// Store the arm form and its feedback elements.
const armHistoryList = document.getElementById("arm-history-list");
const armHistoryStatus = document.getElementById("arm-history-status");
let historyRequest = 0;

// Save the final timer value on the command that just finished.
async function saveMovementTime(robot, id, seconds) {
    // A replay has no command ID of its own. Only a new move saves its time.
    if (id == null) return;

    const account = currentAccount;

    if (!account) return;

    try {
        const response = await fetch(`/api/${robot}/history/${id}/complete`, {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": account.csrfToken
            },
            body: JSON.stringify({ durationSeconds: seconds })
        });

        if (!response.ok) throw new Error("Could not save duration");
        if (account !== currentAccount) return;

        if (robot === "arm") await loadArmHistory();
        else await loadMobileHistory();
    } catch {
        if (account !== currentAccount) return;
        const status = document.getElementById(`${robot}-history-status`);
        status.textContent = "Movement finished, but its time could not be saved.";
    }
}

// Read this account's saved commands in the order returned by Spring.
async function loadArmHistory() {
    const account = currentAccount;
    const request = ++historyRequest;
    if (!account) return;

    armHistoryStatus.textContent = "Loading arm history…";

    try {
        const response = await fetch("/api/arm/history", {
            credentials: "same-origin"
        });

        if (!response.ok) throw new Error("History request failed");

        const movements = await response.json();
        if (!Array.isArray(movements) || !movements.every(isArmMovementResponse)) {
            throw new Error("Invalid history");
        }

        // An older request must not overwrite a newer list.
        if (request !== historyRequest || account !== currentAccount) return;

        const rows = movements.slice().reverse().map(move => {
            const row = document.createElement("li");
            row.textContent = `Roll: ${move.roll}° | Pitch: ${move.pitch}° | ` +
                `Yaw: ${move.yaw}° | Speed: ${move.speed}°/s`;
            
                if (Number.isFinite(move.durationSeconds)) {
                row.textContent += ` | Time: ${move.durationSeconds.toFixed(1)} s`;
            }

            makeHistoryRowSelectable(row, "arm", move);
            return row;
        });

        armHistoryList.replaceChildren(...rows);
        armHistoryStatus.textContent = rows.length ? "" : "No saved arm commands yet.";
    } catch {
        if (request !== historyRequest || account !== currentAccount) return;

        armHistoryList.replaceChildren();
        armHistoryStatus.textContent = "Could not load arm history. Reopen the arm panel to retry.";
    }
}
const armForm = document.getElementById("arm-form");
const armMessage = document.getElementById("arm-message");
const armSubmitButton = armForm.querySelector('button[type="submit"]');

const armInputs = {
    roll: document.getElementById("arm-roll"),
    pitch: document.getElementById("arm-pitch"),
    yaw: document.getElementById("arm-yaw"),
    speed: document.getElementById("arm-speed")
};

let armRequestInProgress = false;

// Connect the movement buttons and timer to the arm panel.
const pauseArmButton = document.getElementById("arm-pause");
const resetArmButton = document.getElementById("arm-reset");
const resetViewButton = document.getElementById("arm-view-reset");
const elapsedOutput = document.getElementById("arm-elapsed");
const totalOutput = document.getElementById("arm-total");

// Keep the active movement and its next browser frame in memory.
let armMotion = null;
let armFrameId = null;

// Display movement feedback as plain text.
function showArmMessage(message, isSuccess = false) {
    armMessage.textContent = message;
    armMessage.classList.remove(
        "form-message--success",
        "form-message--error"
    );

    armMessage.classList.add(
        isSuccess ? "form-message--success" : "form-message--error"
    );

    armMessage.hidden = false;
}

// Remove feedback from the previous movement attempt.
function clearArmMessage() {
    armMessage.textContent = "";
    armMessage.hidden = true;
    armMessage.classList.remove(
        "form-message--success",
        "form-message--error"
    );
}

// Prevent changes and repeated submissions while saving a command.
function setArmBusy(isBusy) {
    armRequestInProgress = isBusy;

    // Wait for the current request or movement before starting another.
    armSubmitButton.disabled = isBusy || armMotion !== null;
    resetArmButton.disabled = isBusy;
    armSubmitButton.textContent = isBusy ? "Sending..." : "Move Arm";
    armForm.setAttribute("aria-busy", String(isBusy));

    Object.values(armInputs).forEach((input) => {
        input.disabled = isBusy;
    });
}

// Read numeric values and apply the same limits as the backend.
function readArmCommand() {
    const command = {};

    for (const [field, input] of Object.entries(armInputs)) {
        const value = input.valueAsNumber;

        // Empty fields and invalid numeric input must not become zero.
        if (input.value.trim() === "" || !Number.isFinite(value)) {
            showArmMessage(`Enter a finite number for ${field}.`);
            input.focus();
            return null;
        }

        command[field] = value;
    }

    if (command.roll < -165 || command.roll > 165) {
        showArmMessage("Roll must be between -165 and 165 degrees.");
        armInputs.roll.focus();
        return null;
    }

    if (command.pitch < -75 || command.pitch > 75) {
        showArmMessage("Pitch must be between -75 and 75 degrees.");
        armInputs.pitch.focus();
        return null;
    }

    if (command.speed <= 0) {
        showArmMessage("Speed must be greater than zero.");
        armInputs.speed.focus();
        return null;
    }

    return command;
}

// Check the saved command before using its values in the simulator.
function isArmMovementResponse(result) {
    return result !== null &&
        typeof result === "object" &&
        Number.isInteger(result.id) &&
        result.id > 0 &&
        ["roll", "pitch", "yaw", "speed"].every(
            (field) => Number.isFinite(result[field])
        ) &&
        result.roll >= -165 &&
        result.roll <= 165 &&
        result.pitch >= -75 &&
        result.pitch <= 75 &&
        result.speed > 0;
}

// Remove protected access when the backend reports an expired session.
function handleArmSessionExpired() {
    currentAccount = null;
    updateAccountControls();
    loginForm.reset();
    clearAccountFeedback(accountMessage);
    armForm.reset();
    clearArmMessage();

    showScreen("login-screen");
    showAccountFeedback(
        loginMessage,
        "Your session has expired. Please log in again."
    );
}

// Validate and submit a movement using the current account's session token.
async function handleArmSubmit(event, sequenceCommand = null) {
    event.preventDefault();

    // Accept one command at a time, including while the arm is paused.
        if (armRequestInProgress || armMotion !== null || (activeArmSequence !== null && sequenceCommand === null)) {
        return;
    }

    clearArmMessage();

    const command = sequenceCommand ?? readArmCommand();

    if (!command) {
        return;
    }

    setArmBusy(true);

    try {
        await sessionStartup;

        if (!currentAccount) {
            handleArmSessionExpired();
            return;
        }

        // Remember which account started the request.
        const requestingAccount = currentAccount;

        const response = await fetch("/api/arm/move", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": requestingAccount.csrfToken
            },
            body: JSON.stringify(command)
        });

        const result = await response.json().catch(() => null);

        // Ignore old responses if the user logged out or changed accounts.
        if (currentAccount !== requestingAccount) {
            return;
        }

        if (response.status === 401) {
            handleArmSessionExpired();
            return;
        }

        if (!response.ok) {
            showArmMessage(
                accountResponseMessage(
                    result,
                    "Movement request failed. Please try again."
                )
            );
            return;
        }

        if (!isArmMovementResponse(result)) {
            showArmMessage(
                "The server returned an unexpected movement response. " +
                "The command may have been saved. Refresh before trying again."
            );
            return;
        }

        // Start moving only after the backend accepts and saves the command.
        startArmMotion(result);
        void loadArmHistory();
        showArmMessage("Movement accepted.", true);
        return true;
    } catch (error) {
        showArmMessage(
            "Unable to connect to the server. Please try again."
        );
    } finally {
        setArmBusy(false);
    }
}

// Handle movement submissions without refreshing the page.
armForm.addEventListener("submit", handleArmSubmit);

// Load the scene only when the user opens the arm screen.
async function showArmScene() {
    const message = document.getElementById("arm-scene-message");

    try {
        if (!armSceneLoading) {
            message.textContent = "Loading the 3D view...";
            message.hidden = false;

            armSceneLoading = import("./arm-scene.js").then((module) => {
                armScene = module.createArmScene(
                    document.getElementById("arm-scene")
                );

                return armScene;
            });
        }

        const view = await armSceneLoading;

        // Use the latest pose even if it changed while loading.
        view.setPose(currentArmPose);
        resetViewButton.disabled = false;
        message.hidden = true;
    } catch (error) {
        // Allow another loading attempt when the screen is opened again.
        armSceneLoading = null;
        message.textContent =
            "The 3D view could not load. Check the browser console for details.";
        message.hidden = false;
        console.error("Unable to load the arm scene:", error);
    }
}

// Keep the text description and the 3D model on the same accepted pose.
function updateArmPose(movement) {
    currentArmPose = {
        roll: movement.roll,
        pitch: movement.pitch,
        yaw: movement.yaw
    };

    // Round only the displayed text. Keep full precision for the 3D movement.
    document.getElementById("arm-current-roll").textContent =
        String(Number(currentArmPose.roll.toFixed(2)));

    document.getElementById("arm-current-pitch").textContent =
        String(Number(currentArmPose.pitch.toFixed(2)));

    document.getElementById("arm-current-yaw").textContent =
        String(Number(currentArmPose.yaw.toFixed(2)));

    if (!armScene) {
        return;
    }

    try {
        armScene.setPose(currentArmPose);
    } catch (error) {
        // A display problem must not be reported as a failed save.
        const message = document.getElementById("arm-scene-message");
        message.textContent =
            "The pose text has updated, but the 3D view could not refresh.";
        message.hidden = false;
        console.error("Unable to render the accepted arm pose:", error);
    }
}

// Start a movement from the current pose to the accepted target.
function startArmMotion(target) {
    const start = { ...currentArmPose };

    // The axis travelling furthest sets the duration for all three axes.
    const rollDistance = Math.abs(target.roll - start.roll);
    const pitchDistance = Math.abs(target.pitch - start.pitch);
    const yawDistance = Math.abs(target.yaw - start.yaw);
    const longestDistance = Math.max(rollDistance, pitchDistance, yawDistance);

    // Dividing first also supports very large yaw values of opposite signs.
    const duration = Number.isFinite(longestDistance)
        ? longestDistance / target.speed
        : Math.abs(target.yaw / 2 - start.yaw / 2) / target.speed * 2;

    elapsedOutput.textContent = "0.0";
    totalOutput.textContent = Number.isFinite(duration)
        ? duration.toFixed(1)
        : "∞";

    // An accepted command may already match the current pose.
    if (duration === 0) {
        updateArmPose(target);
        void saveMovementTime("arm", target.id, 0);
        return;
    }

    // Store active time separately so paused time can be left out.
    armMotion = {
        start,
        target,
        duration,
        elapsedBeforeResume: 0,
        resumedAt: performance.now(),
        paused: false
    };

    pauseArmButton.disabled = false;
    pauseArmButton.textContent = "Pause";
    armFrameId = requestAnimationFrame(drawArmFrame);
}

// Draw the position for one moment and report whether the movement has finished.
function displayArmAtTime(now) {
    const motion = armMotion;
    const activeSeconds = Math.max(0, now - motion.resumedAt) / 1000;
    const elapsed = Math.min(
        motion.duration,
        motion.elapsedBeforeResume + activeSeconds
    );

    elapsedOutput.textContent = elapsed.toFixed(1);

    // Use the exact target at the end to avoid a small rounding difference.
    if (elapsed >= motion.duration) {
        updateArmPose(motion.target);
        void saveMovementTime("arm", motion.target.id, elapsed);
        stopArmPlayback();
        return true;
    }

    // Keep the full yaw distance so 720 degrees produces two complete turns.
    const progress = elapsed / motion.duration;
    const pose = {};

    for (const axis of ["roll", "pitch", "yaw"]) {
        pose[axis] =
            motion.start[axis] * (1 - progress) +
            motion.target[axis] * progress;
    }

    updateArmPose(pose);
    return false;
}

// Request another frame only while the arm is moving.
function drawArmFrame(now) {
    if (armMotion === null || armMotion.paused) {
        return;
    }

    const finished = displayArmAtTime(now);

    if (!finished) {
        armFrameId = requestAnimationFrame(drawArmFrame);
    }
}

// Release the controls when the movement finishes or the user resets it.
function stopArmPlayback() {
    if (armFrameId !== null) {
        cancelAnimationFrame(armFrameId);
    }

    armFrameId = null;
    armMotion = null;
    pauseArmButton.disabled = true;
    pauseArmButton.textContent = "Pause";
    armSubmitButton.disabled = armRequestInProgress;
}

// Freeze the arm and timer, or continue from the same position.
function toggleArmPause() {
    if (armMotion === null) {
        return;
    }

    const now = performance.now();

    // Resume using a new start time so the pause is excluded.
    if (armMotion.paused) {
        armMotion.resumedAt = now;
        armMotion.paused = false;
        pauseArmButton.textContent = "Pause";
        armFrameId = requestAnimationFrame(drawArmFrame);
        return;
    }

    // Draw the position at the exact moment the user presses Pause.
    cancelAnimationFrame(armFrameId);
    armFrameId = null;

    if (displayArmAtTime(now)) {
        return;
    }

    armMotion.elapsedBeforeResume +=
        Math.max(0, now - armMotion.resumedAt) / 1000;

    armMotion.paused = true;
    pauseArmButton.textContent = "Resume";
}

// Return the simulator to its starting pose without saving another command.
function resetArm() {
    cancelArmSequence();
    stopArmPlayback();
    updateArmPose({ roll: 0, pitch: 0, yaw: 0 });

    elapsedOutput.textContent = "0.0";
    totalOutput.textContent = "0.0";

    armForm.reset();
    clearArmMessage();
}

// Connect each button to its movement or camera action.
pauseArmButton.addEventListener("click", toggleArmPause);
resetArmButton.addEventListener("click", resetArm);

resetViewButton.addEventListener("click", () => {
    if (armScene) {
        armScene.resetView();
    }
});

// Connect the mobile form, position display and canvas to the simulator.
const mobileHistoryList = document.getElementById("mobile-history-list");
const mobileHistoryStatus = document.getElementById("mobile-history-status");
let mobileHistoryRequest = 0;

// Load the saved destinations for the signed-in user.
async function loadMobileHistory() {
    const account = currentAccount;
    if (!account) return;

    const request = ++mobileHistoryRequest;
    mobileHistoryStatus.textContent = "Loading mobile history…";

    try {
        const response = await fetch("/api/mobile/history", {
            credentials: "same-origin"
        });
        if (!response.ok) throw new Error("History request failed");

        const movements = await response.json();
        if (!Array.isArray(movements)) throw new Error("Invalid history");

        // Ignore an old response after another load or account change.
        if (request !== mobileHistoryRequest || account !== currentAccount) return;

        const rows = movements.slice().reverse().map(move => {
            const row = document.createElement("li");
            row.textContent = `X: ${move.x} | Y: ${move.y} | Speed: ${move.speed} grid units/s`;
            
            if (Number.isFinite(move.durationSeconds)) {
                row.textContent += ` | Time: ${move.durationSeconds.toFixed(2)} s`;
            }

            makeHistoryRowSelectable(row, "mobile", move);
            return row;
        });

        mobileHistoryList.replaceChildren(...rows);
        mobileHistoryStatus.textContent = rows.length ? "" : "No saved mobile commands yet.";
    } catch {
        if (request !== mobileHistoryRequest || account !== currentAccount) return;

        mobileHistoryList.replaceChildren();
        mobileHistoryStatus.textContent = "Could not load mobile history. Reopen the panel to retry.";
    }
}

const mobileForm = document.getElementById("mobile-form");
const mobileMessage = document.getElementById("mobile-message");
const mobileCanvas = document.getElementById("mobile-grid");
const mobileContext = mobileCanvas.getContext("2d");
const mobileMoveButton = mobileForm.querySelector('button[type="submit"]');
const mobileCurrentX = document.getElementById("mobile-current-x");
const mobileCurrentY = document.getElementById("mobile-current-y");

const mobileInputs = {
    x: document.getElementById("mobile-x"),
    y: document.getElementById("mobile-y"),
    speed: document.getElementById("mobile-speed")
};
// Store the car's position, body angle and front wheel angle.
const car = { x: 0, y: 0, angle: 0, steering: 0 };
const view = { x: 0, y: 0, scale: 20, follow: true };

let drive = null;
let frame = null;
let lastFrame = 0;
let elapsed = 0;
let actualSpeed = 0;
let paused = false;
let mobileBusy = false;
let activeMobilePath = null;
const mobilePathInput = document.getElementById("mobile-path");
const mobilePathRun = document.getElementById("mobile-path-run");
const mobilePathStatus = document.getElementById("mobile-path-status");
let drag = null;

// Place Pause and Reset beside the camera's Recenter button.
const recenter = document.getElementById("mobile-recenter");

const pause = document.createElement("button");
pause.type = "button";
pause.className = recenter.className;
recenter.after(pause);

// Return the car immediately to its starting position.
const mobileResetButton = document.createElement("button");
mobileResetButton.id = "mobile-reset";
mobileResetButton.type = "button";
mobileResetButton.className = recenter.className;
mobileResetButton.textContent = "Reset";
pause.after(mobileResetButton);

mobileResetButton.addEventListener("click", () => {
    // Wait for a pending server response before allowing a reset.
    if (mobileBusy && !drive) {
        return;
    }

    resetMobile();
});

const motionStatus = document.createElement("p");
motionStatus.className = "mobile-position";
document.getElementById("mobile-position").after(motionStatus);

// Show the result of the movement request below the form.
function showMobileMessage(text, success = false) {
    mobileMessage.textContent = text;
    mobileMessage.classList.toggle("form-message--success", success);
    mobileMessage.classList.toggle("form-message--error", !success);
    mobileMessage.hidden = false;
}

// Allow one movement request at a time.
function setMobileBusy(busy) {
    mobileBusy = busy;
    mobileMoveButton.disabled = busy || activeMobilePath !== null;

    for (const input of Object.values(mobileInputs)) {
        input.disabled = busy;
    }
}

// Read the target coordinates and check that the speed is positive.
function readMobileCommand() {
    const command = {};

    for (const [field, input] of Object.entries(mobileInputs)) {
        const value = input.valueAsNumber;

        if (!Number.isFinite(value)) {
            showMobileMessage(`Enter a finite number for ${field}.`);
            input.focus();
            return null;
        }

        command[field] = value;
    }

    if (command.speed <= 0) {
        showMobileMessage("Speed must be greater than zero.");
        mobileInputs.speed.focus();
        return null;
    }

    return command;
}

// Draw the original 32 by 18 pixel car around its centre.
function drawCar(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(car.angle);

    // The rear tyres stay straight. The front pair turns towards the target.
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(-14, -12, 10, 4);
    ctx.fillRect(-14, 8, 10, 4);

    for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(8, side * 10);
        ctx.rotate(car.steering);
        ctx.fillRect(-5, side < 0 ? -4 : 0, 10, 4);
        ctx.restore();
    }

    // Draw the two axles underneath the body.
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 2;
    ctx.beginPath();

    for (const axle of [-9, 8]) {
        ctx.moveTo(axle, -9);
        ctx.lineTo(axle, 9);
    }

    ctx.stroke();

    // Draw the dark-blue body and light-blue windscreen.
    ctx.fillStyle = "#1d3557";
    ctx.beginPath();
    ctx.roundRect(-16, -9, 32, 18, 4);
    ctx.fill();

    ctx.fillStyle = "#a8dadc";
    ctx.beginPath();
    ctx.roundRect(-4, -6, 12, 12, 2);
    ctx.fill();

    // Add the rear detail and the two red lights at the front.
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.arc(-8, 0, 1.5, 0, 2 * Math.PI);
    ctx.fill();

    ctx.fillStyle = "#e63946";
    ctx.fillRect(10, -4, 6, 3);
    ctx.fillRect(10, 1, 6, 3);

    ctx.restore();
}

// Draw the grid, coloured axes, destination ring and car.
function drawMobileGrid() {
    const width = mobileCanvas.clientWidth;
    if (!width || !mobileContext) return;

    const height = Math.round(width * 0.6);

    if (mobileCanvas.width !== width || mobileCanvas.height !== height) {
        mobileCanvas.width = width;
        mobileCanvas.height = height;
    }

    // Keep the car in the middle while camera tracking is active.
    if (view.follow) {
        view.x = car.x;
        view.y = car.y;
    }

    const ctx = mobileContext;
    const ox = width / 2 - view.x * view.scale;
    const oy = height / 2 + view.y * view.scale;
    const gap = view.scale * (view.scale < 10 ? 5 : 1);

    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (let x = ox % gap; x < width; x += gap) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
    }

    for (let y = oy % gap; y < height; y += gap) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
    }

    ctx.stroke();

    // Use blue for the Y axis and red for the X axis.
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#2563eb";
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox, height);
    ctx.stroke();

    ctx.strokeStyle = "#dc2626";
    ctx.beginPath();
    ctx.moveTo(0, oy);
    ctx.lineTo(width, oy);
    ctx.stroke();

    ctx.font = "bold 14px Consolas, monospace";
    ctx.fillStyle = "#2563eb";
    ctx.fillText("Y+", ox + 10, 20);
    ctx.fillStyle = "#dc2626";
    ctx.fillText("X+", width - 28, oy - 10);

    // The target marker moves with the grid. The car keeps its screen size.
    const target = drive || car;
    ctx.strokeStyle = "#e63946";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(
        ox + target.x * view.scale,
        oy - target.y * view.scale,
        6, 0, 2 * Math.PI
    );
    ctx.stroke();

    drawCar(ctx, ox + car.x * view.scale, oy - car.y * view.scale);
}

// Update the position, actual speed, movement time and pause button.
function refreshMobile() {
    mobileCurrentX.textContent = String(Number(car.x.toFixed(2)));
    mobileCurrentY.textContent = String(Number(car.y.toFixed(2)));

    motionStatus.textContent =
        `Time: ${elapsed.toFixed(2)} s | ` +
        `Speed: ${actualSpeed.toFixed(2)} grid units/s`;

    pause.textContent = paused ? "Resume" : "Pause";
    pause.disabled = !drive;
    drawMobileGrid();
}

// Use the original steering rule on each animation frame.
function advanceMobile(now) {
    frame = null;
    if (!drive || paused) return;

    // Limit a single movement step when the browser returns from a slow frame.
    const seconds = Math.max(0, (now - lastFrame) / 1000);
    const dt = Math.min(seconds, 0.1);
    lastFrame = now;
    elapsed += seconds;

    const dx = drive.x - car.x;
    const dy = drive.y - car.y;
    const distance = Math.hypot(dx, dy);

    // Canvas angles turn clockwise, while positive grid Y points upwards.
    const difference = Math.atan2(-dy, dx) - car.angle;
    const error = Math.atan2(Math.sin(difference), Math.cos(difference));

    // Slow down during a turn. If the target is behind, turn before driving.
    const step = drive.speed * Math.max(0, Math.cos(error)) * dt;

    if (distance > 0.15) {
        if (Math.abs(error) > 0.01) {
            car.angle += Math.sign(error) * Math.min(Math.abs(error), 6 * dt);
        }

        car.steering = Math.max(-0.6, Math.min(0.6, error));
    }

        // Stop at the target and keep the completed movement time visible.
    if (distance <= 0.15 || step >= distance) {
        car.x = drive.x;
        car.y = drive.y;
        car.steering = 0;
        void saveMovementTime("mobile", drive.id, elapsed);
        drive = null;
        actualSpeed = 0;
        setMobileBusy(false);
    } else {
        car.x += Math.cos(car.angle) * step;
        car.y -= Math.sin(car.angle) * step;
        actualSpeed = dt > 0 ? step / dt : 0;
        frame = requestAnimationFrame(advanceMobile);
    }

    refreshMobile();
}

// The existing form calls this after Spring accepts the movement.
function animateMobileMovement(target) {
    drive = target;
    elapsed = 0;
    paused = false;
    lastFrame = performance.now();

    refreshMobile();
    frame = requestAnimationFrame(advanceMobile);
}

// Reset the car and camera when the signed-in account changes.
function resetMobile() {
    activeMobilePath = null;
    mobilePathRun.disabled = false;
    mobilePathInput.disabled = false;
    mobilePathStatus.textContent = "";
    cancelAnimationFrame(frame);
    frame = null;
    drive = null;
    drag = null;
    paused = false;
    elapsed = 0;
    actualSpeed = 0;

    Object.assign(car, { x: 0, y: 0, angle: 0, steering: 0 });
    Object.assign(view, { x: 0, y: 0, scale: 20, follow: true });

    mobileForm.reset();
    mobileMessage.hidden = true;
    setMobileBusy(false);
    refreshMobile();
}

// Freeze the car and resume from the same position and direction.
pause.addEventListener("click", () => {
    if (!drive) return;

    paused = !paused;

    if (paused) {
        cancelAnimationFrame(frame);
        frame = null;
        actualSpeed = 0;
    } else {
        lastFrame = performance.now();
        frame = requestAnimationFrame(advanceMobile);
    }

    refreshMobile();
});

// Zoom around the pointer or the centre of the canvas.
function zoomMobile(factor, x = 0, y = 0) {
    const old = view.scale;
    view.scale = Math.max(5, Math.min(150, old * factor));
    view.follow = false;

    view.x += x * (1 / old - 1 / view.scale);
    view.y -= y * (1 / old - 1 / view.scale);
    drawMobileGrid();
}

document.getElementById("mobile-zoom-in").onclick = () => zoomMobile(1.5);
document.getElementById("mobile-zoom-out").onclick = () => zoomMobile(1 / 1.5);

recenter.onclick = () => {
    view.follow = true;
    drawMobileGrid();
};

mobileCanvas.addEventListener("wheel", event => {
    event.preventDefault();
    const box = mobileCanvas.getBoundingClientRect();

    zoomMobile(
        event.deltaY < 0 ? 1.1 : 1 / 1.1,
        event.clientX - box.left - box.width / 2,
        event.clientY - box.top - box.height / 2
    );
}, { passive: false });

// Pan with a mouse or touch. Recenter turns camera tracking back on.
mobileCanvas.onpointerdown = event => {
    if (event.button !== 0 || drag) return;

    view.follow = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    mobileCanvas.setPointerCapture(event.pointerId);
};

mobileCanvas.onpointermove = event => {
    if (!drag || drag.id !== event.pointerId) return;

    view.x -= (event.clientX - drag.x) / view.scale;
    view.y += (event.clientY - drag.y) / view.scale;

    drag.x = event.clientX;
    drag.y = event.clientY;
    drawMobileGrid();
};

mobileCanvas.onlostpointercapture = () => {
    drag = null;
};

// Redraw when the mobile panel opens or the browser changes size.
new ResizeObserver(drawMobileGrid).observe(mobileCanvas);

// Save the command through the backend before starting the animation.
async function handleMobileSubmit(event) {
    event.preventDefault();

    if (mobileBusy || activeMobilePath !== null) return;

    const command = readMobileCommand();
    if (command) await sendMobileCommand(command);
}

// Both the single-move form and the path runner save through this function.
async function sendMobileCommand(command) {
    const account = currentAccount;

    if (!account) {
        showScreen("login-screen");
        return;
    }

    setMobileBusy(true);

    try {
        const response = await fetch("/api/mobile/move", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": account.csrfToken
            },
            body: JSON.stringify(command)
        });

        const result = await response.json().catch(() => null);

        // Ignore an old response if a different user has since signed in.
        if (currentAccount !== account) {
            return;
        }

        if (response.status === 401) {
            currentAccount = null;
            updateAccountControls();
            loginForm.reset();
            showScreen("login-screen");
            showAccountFeedback(
                loginMessage,
                "Your session has expired. Please log in again."
            );
            return;
        }

        if (!response.ok) {
                        // Show the HTTP status so a failed movement is easier to diagnose.
            const reason = accountResponseMessage(
                result,
                result?.error || response.statusText || "Request failed"
            );
            showMobileMessage(`Movement request failed (${response.status}): ${reason}`);
            setMobileBusy(false);
            return;
        }

        // Animate only when the server returns a complete saved command.
        if (!result || !Number.isInteger(result.id) || result.id <= 0 ||
            !Number.isFinite(result.x) || !Number.isFinite(result.y) ||
            !Number.isFinite(result.speed) || result.speed <= 0) {
            showMobileMessage(
                "Unexpected movement response. The command may have been saved."
            );
            setMobileBusy(false);
            return;
        }

        showMobileMessage("Movement accepted.", true);
        animateMobileMovement(result);
        void loadMobileHistory();
        return true;
    } catch (error) {
        if (currentAccount === account) {
            showMobileMessage("Unable to connect to the server. Please try again.");
            setMobileBusy(false);
        }
    }
}

// Connect the movement form and draw the car at its starting position.
mobileForm.addEventListener("submit", handleMobileSubmit);
refreshMobile();

// Read the selected command from the rows currently shown in this panel.
function getSelectedHistoryCommand(robot) {
    const list = document.getElementById(`${robot}-history-list`);
    const button = list.querySelector('button[aria-pressed="true"]');
    return button ? historyCommands.get(button) : null;
}

document.getElementById("arm-replay").addEventListener("click", () => {
    if (!currentAccount) return;

    if (activeArmSequence !== null || armRequestInProgress || armMotion !== null) {
        showArmMessage("Finish or reset the current movement before replaying.");
        return;
    }

    const move = getSelectedHistoryCommand("arm");
    if (!move) {
        showArmMessage("Select an arm history row first.");
        return;
    }

    // Pass only the motion values. The saved row and its time stay unchanged.
    const { roll, pitch, yaw, speed } = move;
    startArmMotion({ roll, pitch, yaw, speed });
    setArmBusy(false);
    showArmMessage("Replaying the selected arm command.", true);
});

document.getElementById("mobile-replay").addEventListener("click", () => {
    if (!currentAccount) return;

    if (mobileBusy || activeMobilePath !== null) {
        showMobileMessage("Finish or reset the current movement before replaying.");
        return;
    }

    const move = getSelectedHistoryCommand("mobile");
    if (!move) {
        showMobileMessage("Select a mobile history row first.");
        return;
    }

    const { x, y, speed } = move;
    setMobileBusy(true);
    animateMobileMovement({ x, y, speed });
    showMobileMessage("Replaying the selected mobile command.", true);
});

// Clear only this account's saved commands for the selected robot.
async function clearRobotHistory(robot) {
    const account = currentAccount;
    if (!account) return;

    const isArm = robot === "arm";
    const list = isArm ? armHistoryList : mobileHistoryList;
    const status = isArm ? armHistoryStatus : mobileHistoryStatus;
    const button = document.getElementById(`${robot}-clear-history`);

    if (button.disabled) return;

    // Let an active movement finish saving its time before clearing it.
        if (isArm ? activeArmSequence !== null || armRequestInProgress || armMotion !== null : activeMobilePath !== null || mobileBusy) {
        status.textContent = "Finish or reset the current movement before clearing history.";
        return;
    }

    if (!window.confirm(`Clear all saved ${robot} commands?`)) return;

    button.disabled = true;

    try {
        const response = await fetch(`/api/${robot}/history`, {
            method: "DELETE",
            credentials: "same-origin",
            headers: { "X-CSRF-Token": account.csrfToken }
        });

        if (currentAccount !== account) return;
        if (!response.ok) throw new Error("Clear request failed");

        // An older history request must not put deleted rows back on screen.
        if (isArm) historyRequest++;
        else mobileHistoryRequest++;

        selectedHistoryId[robot] = null;
        list.replaceChildren();
        status.textContent = `No saved ${robot} commands yet.`;
    } catch {
        if (currentAccount === account) {
            status.textContent = "Could not clear history. Reopen the panel to check and retry.";
        }
    } finally {
        button.disabled = false;
    }
}

document.getElementById("arm-clear-history").addEventListener("click", () => {
    void clearRobotHistory("arm");
});

document.getElementById("mobile-clear-history").addEventListener("click", () => {
    void clearRobotHistory("mobile");
});

const armSequenceInput = document.getElementById("arm-sequence");
const armSequenceRun = document.getElementById("arm-sequence-run");
const armSequenceStatus = document.getElementById("arm-sequence-status");

const waitMs = ms => new Promise(resolve => setTimeout(resolve, ms));

// Stop the remaining commands. The existing reset code stops the current motion.
function cancelArmSequence() {
    if (activeArmSequence === null) return;

    activeArmSequence = null;
    armSequenceRun.disabled = false;
    armSequenceInput.disabled = false;
    armSequenceStatus.textContent = "Sequence stopped.";
}

armSequenceRun.addEventListener("click", async () => {
    if (!currentAccount || activeArmSequence !== null) return;

    if (armRequestInProgress || armMotion !== null) {
        armSequenceStatus.textContent =
            "Finish or reset the current arm movement first.";
        return;
    }

    const run = {};
    const account = currentAccount;
    activeArmSequence = run;
    armSequenceRun.disabled = true;
    armSequenceInput.disabled = true;

    const isCurrent = () =>
        activeArmSequence === run && currentAccount === account;

    try {
        if (!isCurrent()) return;

        // Validate every line before saving or moving anything.
        const commands = parseSequence("arm", armSequenceInput.value);

        for (const [index, command] of commands.entries()) {
            if (!isCurrent()) return;

            armSequenceStatus.textContent =
                `Running movement ${index + 1} of ${commands.length}.`;

            const accepted = await handleArmSubmit(new Event("submit"), command);
            if (!isCurrent()) return;

            if (!accepted) {
                armSequenceStatus.textContent =
                    `Sequence stopped at movement ${index + 1}.`;
                return;
            }

            // A paused arm still has an active motion, so the next line waits.
            while (isCurrent() && armMotion !== null) {
                await waitMs(25);
            }

            if (!isCurrent()) return;

            if (index < commands.length - 1) {
                await waitMs(500);
            }
        }

        if (isCurrent()) {
            armSequenceStatus.textContent =
                `Sequence complete: ${commands.length} movements.`;
        }
    } catch (error) {
        if (isCurrent()) armSequenceStatus.textContent = error.message;
    } finally {
        if (activeArmSequence === run) {
            activeArmSequence = null;
            armSequenceRun.disabled = false;
            armSequenceInput.disabled = false;
        }
    }
});

mobilePathRun.addEventListener("click", async () => {
    if (!currentAccount || activeMobilePath !== null) return;

    if (mobileBusy) {
        mobilePathStatus.textContent = "Finish or reset the current movement first.";
        return;
    }

    let waypoints;
    try {
        // Check the whole path before sending the first waypoint.
        waypoints = parseSequence("mobile", mobilePathInput.value);
    } catch (error) {
        mobilePathStatus.textContent = error.message;
        return;
    }

    const run = {};
    const account = currentAccount;
    const isCurrent = () => activeMobilePath === run && currentAccount === account;

    activeMobilePath = run;
    mobilePathRun.disabled = true;
    mobilePathInput.disabled = true;
    setMobileBusy(false);

    try {
        for (const [index, waypoint] of waypoints.entries()) {
            if (!isCurrent()) return;

            mobilePathStatus.textContent =
                `Driving to waypoint ${index + 1} of ${waypoints.length}.`;

            const accepted = await sendMobileCommand(waypoint);
            if (!isCurrent()) return;

            if (!accepted) {
                mobilePathStatus.textContent =
                    `Path stopped at waypoint ${index + 1}.`;
                return;
            }

            // A paused car still has a destination, so the path waits too.
            while (isCurrent() && drive !== null) {
                await waitMs(25);
            }

            if (!isCurrent()) return;

            if (index < waypoints.length - 1) {
                await waitMs(500);
            }
        }

        mobilePathStatus.textContent = `Path complete: ${waypoints.length} waypoints.`;
    } finally {
        if (activeMobilePath === run) {
            activeMobilePath = null;
            mobilePathRun.disabled = false;
            mobilePathInput.disabled = false;
            setMobileBusy(false);
        }
    }
});

// Restore the account after all simulator controls are ready.
const sessionStartup = restoreLoginSession();