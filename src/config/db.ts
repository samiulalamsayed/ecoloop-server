import mongoose from "mongoose";

let connectionPromise: Promise<typeof mongoose> | null = null;

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return mongoose;
    }

    if (!connectionPromise) {
        connectionPromise = mongoose
            .connect(process.env.MONGODB_ATLAS as string, {
                // Serverless instances must not each open a default
                // 100-connection pool against Atlas.
                maxPoolSize: 10,
                minPoolSize: 0,
                serverSelectionTimeoutMS: 5000,
            })
            .then((connection) => {
                console.log("MongoDB Connected Successfully!");
                return connection;
            })
            .catch((error) => {
                connectionPromise = null;
                console.error("MongoDB Connection Failed:", error);
                throw error;
            });
    }

    return connectionPromise;
};

export default connectDB;