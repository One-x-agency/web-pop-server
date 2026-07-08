const ERROR_CODE_STATUS: Record<string, number> = {
    BAD_REQUEST: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    INTERNAL_SERVER_ERROR: 500,
};

class ServerError extends Error {

    private code: string;
    private httpStatusCode: number;
    private details: any;

    // Accepts either (code, message, details) with a known code such as
    // 'NOT_FOUND', or the legacy (message, details) form which maps to 400.
    constructor(codeOrMessage: string, message?: string, details?: any) {

        super();
        this.name = 'ServerError';

        if (codeOrMessage in ERROR_CODE_STATUS) {
            this.code = codeOrMessage.toLowerCase();
            this.httpStatusCode = ERROR_CODE_STATUS[codeOrMessage];
            this.message = message || codeOrMessage;
            this.details = details;
        } else {
            this.code = 'error';
            this.httpStatusCode = 400;
            this.message = codeOrMessage;
            this.details = message ?? details;
        }
    }

    info() {

        return {
            httpStatusCode: this.httpStatusCode,
            body: {
                code: this.code,
                message: this.message,
                details: this.details,
            },
        };
    }
}

export default ServerError;
