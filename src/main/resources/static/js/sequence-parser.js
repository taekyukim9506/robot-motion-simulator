const fields = {
    arm: ["roll", "pitch", "yaw", "speed"],
    mobile: ["x", "y", "speed"]
};

// Read one command per line. Return the commands only if every line is valid.
function parseSequence(robot, text) {
    const names = fields[robot];
    const commands = [];
    const lines = text.split(/\r?\n/);

    for (const [index, raw] of lines.entries()) {
        if (!raw.trim()) continue;

        const cells = raw.split(",").map(cell => cell.trim());
        const line = index + 1;

        if (cells.length !== names.length) {
            throw new Error(`Line ${line}: enter ${names.join(", ")}.`);
        }

        const command = {};
        for (const [i, field] of names.entries()) {
            const value = Number(cells[i]);

            // A blank coordinate is missing. An entered zero is valid.
            if (!cells[i] || !Number.isFinite(value)) {
                throw new Error(`Line ${line}: enter a number for ${field}.`);
            }

            command[field] = value;
        }

        if (robot === "arm" && Math.abs(command.roll) > 165) {
            throw new Error(`Line ${line}: roll must be between -165 and 165.`);
        }

        if (robot === "arm" && Math.abs(command.pitch) > 75) {
            throw new Error(`Line ${line}: pitch must be between -75 and 75.`);
        }

        if (command.speed <= 0) {
            throw new Error(`Line ${line}: speed must be greater than zero.`);
        }

        commands.push(command);
    }

    if (!commands.length) throw new Error("Enter at least one command.");
    return commands;
}

// Let the Node tests use the same parser as the website.
if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseSequence };
}