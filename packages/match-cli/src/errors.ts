/** Something the user can fix. The runner prints its message on one line, without a stack trace. */
export class CliError extends Error {}

const LONGEST = 200;

/** Shortens what the user typed for use in a message. The end of a path says the most. */
export const show = (text: string) => (text.length > LONGEST ? `…${text.slice(-LONGEST)}` : text);

/** One line, without characters that could control the terminal. */
export const oneLine = (message: string) => message.replace(/\p{Cc}+/gu, ' ');
