// Raw terminal cursors count UTF-16 code units, not bytes or screen columns.
// Fixed-size coalesced blocks avoid repeatedly copying the complete retained
// tail when a noisy process evicts only its latest chunk's worth of output.
const BLOCK_CHARS = 64 * 1024;
export class RetainedText {
    blocks = [];
    first = 0;
    chars = 0;
    get length() { return this.chars; }
    slice(start = 0, end = this.length) {
        // Match String.slice for the internal integer cursor and preview inputs.
        start = start < 0 ? Math.max(0, this.length + start) : Math.min(this.length, start);
        end = end < 0 ? Math.max(0, this.length + end) : Math.min(this.length, end);
        if (end <= start)
            return "";
        const parts = [];
        let cursor = 0;
        for (let index = this.first; index < this.blocks.length; index++) {
            const block = this.blocks[index];
            const next = cursor + block.length;
            if (start < next && cursor < end)
                parts.push(block.slice(Math.max(0, start - cursor), Math.min(block.length, end - cursor)));
            if (next >= end)
                break;
            cursor = next;
        }
        return parts.length === 1 ? parts[0] : parts.join("");
    }
    // Capture evicted text only for the chronological archive. The independent
    // stream/PTY tails need only the count; no unwanted full-tail join.
    append(text, maxChars, captureEvicted = false) {
        const overflow = Math.max(0, this.length + text.length - maxChars);
        let oldDrop = Math.min(this.length, overflow);
        const inputDrop = overflow - oldDrop;
        const evicted = captureEvicted && overflow ? this.slice(0, oldDrop) + text.slice(0, inputDrop) : "";
        this.chars -= oldDrop;
        while (oldDrop > 0 && this.first < this.blocks.length) {
            const block = this.blocks[this.first];
            if (oldDrop < block.length) {
                this.blocks[this.first] = block.slice(oldDrop);
                break;
            }
            oldDrop -= block.length;
            this.blocks[this.first++] = ""; // immediately release evicted content
        }
        if (this.first === this.blocks.length) {
            this.blocks = [];
            this.first = 0;
        }
        else if (this.first >= 32 && this.first * 2 >= this.blocks.length) {
            this.blocks = this.blocks.slice(this.first);
            this.first = 0;
        }
        let offset = inputDrop;
        this.chars += text.length - offset;
        const last = this.blocks.length - 1;
        if (last >= this.first && offset < text.length) {
            const block = this.blocks[last];
            const take = Math.min(BLOCK_CHARS - block.length, text.length - offset);
            if (take > 0) {
                this.blocks[last] = block + text.slice(offset, offset + take);
                offset += take;
            }
        }
        while (offset < text.length) {
            this.blocks.push(text.slice(offset, offset + BLOCK_CHARS));
            offset += BLOCK_CHARS;
        }
        return { overflow, evicted };
    }
    // First truncation saves a bounded leading preview from old+incoming text.
    // This is not necessarily inside the final tail when a single chunk is big.
    prefixWith(text, maxChars) {
        const prefix = this.slice(0, maxChars);
        return prefix.length < maxChars ? prefix + text.slice(0, maxChars - prefix.length) : prefix;
    }
}
export function stripOutputAnsi(value) {
    return value
        .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/gu, "")
        .replace(/\u001bP.*?\u001b\\/gsu, "")
        .replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, "")
        .replace(/\u001b[@-_]/gu, "")
        .replace(/\r\n/gu, "\n")
        .replace(/\r/gu, "\n");
}
