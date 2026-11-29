// A message meant to be shown to the person using the app, in simple words.
export class AppError extends Error {
  constructor(message, code = 'invalid') {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}
