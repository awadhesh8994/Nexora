export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const badRequest = (m = 'Bad request') => new ApiError(400, m);
export const unauthorized = (m = 'Please sign in') => new ApiError(401, m);
export const forbidden = (m = 'You do not have permission to do that') => new ApiError(403, m);
export const notFound = (m = 'Not found') => new ApiError(404, m);
export const conflict = (m = 'Already exists') => new ApiError(409, m);
