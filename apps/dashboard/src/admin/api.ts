import { apiRequest, type RequestOptions, type ResponseSchema } from '../shared/request';

export { API_TIMEOUT_MS as ADMIN_API_TIMEOUT_MS, ApiError as AdminApiError } from '../shared/request';
export type { RequestOptions as AdminRequestOptions, ResponseSchema } from '../shared/request';

/** Call one `/v1/admin/*` route. */
export const adminRequest = <T,>(path: string, options: RequestOptions, schema: ResponseSchema<T>): Promise<T> =>
  apiRequest(`/v1/admin${path}`, options, schema);
