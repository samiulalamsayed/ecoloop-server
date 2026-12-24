const getGatewayBaseUrl = (): string => {
    const override = process.env.SSLCOMMERZ_BASE_URL?.trim().replace(
        /\/+$/,
        ""
    );

    if (override) {
        return override;
    }

    const isLive = process.env.SSLCOMMERZ_IS_LIVE === "true";

    return isLive
        ? "https://securepay.sslcommerz.com"
        : "https://sandbox.sslcommerz.com";
};

const getCredentials = () => {
    const storeId = process.env.SSLCOMMERZ_STORE_ID?.trim();
    const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD?.trim();

    if (!storeId || !storePassword) {
        throw new Error("SSLCommerz credentials are missing!");
    }

    return {
        storeId,
        storePassword,
    };
};

type GatewaySessionResponse = {
    status: string;
    GatewayPageURL?: string;
    failedreason?: string;
};

export type GatewayValidationResponse = {
    status: string;
    tran_id: string;
    val_id: string;
    amount: string;
    currency: string;
    bank_tran_id?: string;
    APIConnect?: string;
    [key: string]: unknown;
};

type GatewayTransaction = {
    tran_id: string;
    status: string;
    val_id?: string;
    amount?: string;
    currency?: string;
    bank_tran_id?: string;
    [key: string]: unknown;
};

export type GatewayQueryResponse = {
    APIConnect: string;
    element: GatewayTransaction[];
};

type GatewayQueryRawResponse = {
    APIConnect?: string;
    status?: string;
    tran_id?: string;
    val_id?: string;
    amount?: string;
    currency?: string;
    bank_tran_id?: string;
    element?: GatewayTransaction[];
    [key: string]: unknown;
};

// Parse JSON response safely
const parseJsonResponse = async <T>(
    response: Response,
    errorMessage: string
): Promise<T> => {
    try {
        return (await response.json()) as T;
    } catch {
        throw new Error(errorMessage);
    }
};

// Create payment session
export const createPaymentSession = async (
    paymentData: Record<string, string>
): Promise<GatewaySessionResponse> => {
    const { storeId, storePassword } = getCredentials();

    const response = await fetch(
        `${getGatewayBaseUrl()}/gwprocess/v4/api.php`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Accept: "application/json",
            },
            body: new URLSearchParams({
                ...paymentData,
                store_id: storeId,
                store_passwd: storePassword,
            }),
            signal: AbortSignal.timeout(15000),
        }
    );

    if (!response.ok) {
        throw new Error(
            `SSLCommerz session request failed: ${response.status}`
        );
    }

    const result = await parseJsonResponse<GatewaySessionResponse>(
        response,
        "Invalid response received from SSLCommerz!"
    );

    if (
        result.status !== "SUCCESS" ||
        !result.GatewayPageURL
    ) {
        // The gateway definitively rejected session creation (parsed
        // FAILED response): no payable transaction exists at the
        // gateway, unlike network/timeout errors above.
        const error = new Error(
            result.failedreason ||
            "Payment session creation failed!"
        ) as Error & { gatewayDefinitiveFailure?: boolean };

        error.gatewayDefinitiveFailure = true;

        throw error;
    }

    return result;
};

// Validate payment using validation ID
export const validatePayment = async (
    valId: string
): Promise<GatewayValidationResponse> => {
    if (!valId?.trim()) {
        throw new Error("Validation ID is required!");
    }

    const { storeId, storePassword } = getCredentials();

    const url = new URL(
        `${getGatewayBaseUrl()}/validator/api/validationserverAPI.php`
    );

    url.searchParams.set("val_id", valId);
    url.searchParams.set("store_id", storeId);
    url.searchParams.set("store_passwd", storePassword);
    url.searchParams.set("format", "json");

    const response = await fetch(url, {
        method: "GET",
        headers: {
            Accept: "application/json",
        },
        signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
        throw new Error(
            `SSLCommerz validation failed: ${response.status}`
        );
    }

    const result =
        await parseJsonResponse<GatewayValidationResponse>(
            response,
            "Invalid payment validation response from SSLCommerz!"
        );

    return result;
};

// Query transaction using transaction ID
export const queryTransaction = async (
    transactionId: string
): Promise<GatewayQueryResponse> => {
    if (!transactionId?.trim()) {
        throw new Error("Transaction ID is required!");
    }

    const { storeId, storePassword } = getCredentials();

    const url = new URL(
        `${getGatewayBaseUrl()}/validator/api/merchantTransIDvalidationAPI.php`
    );

    url.searchParams.set("tran_id", transactionId);
    url.searchParams.set("store_id", storeId);
    url.searchParams.set("store_passwd", storePassword);
    url.searchParams.set("v", "1");
    url.searchParams.set("format", "json");

    const response = await fetch(url, {
        method: "GET",
        headers: {
            Accept: "application/json",
        },
        signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
        throw new Error(
            `SSLCommerz transaction query failed: ${response.status}`
        );
    }

    const result =
        await parseJsonResponse<GatewayQueryRawResponse>(
            response,
            "Invalid transaction query response from SSLCommerz!"
        );

    if (result.APIConnect !== "DONE") {
        throw new Error(
            "SSLCommerz API connection failed!"
        );
    }

    // Normalize transaction response
    let transactions: GatewayTransaction[] = [];

    if (Array.isArray(result.element)) {
        transactions = result.element;
    } else if (result.tran_id && result.status) {
        transactions = [
            {
                tran_id: result.tran_id,
                status: result.status,

                ...(result.val_id !== undefined && {
                    val_id: result.val_id,
                }),

                ...(result.amount !== undefined && {
                    amount: result.amount,
                }),

                ...(result.currency !== undefined && {
                    currency: result.currency,
                }),

                ...(result.bank_tran_id !== undefined && {
                    bank_tran_id: result.bank_tran_id,
                }),
            },
        ];
    }

    return {
        APIConnect: result.APIConnect,
        element: transactions,
    };
};