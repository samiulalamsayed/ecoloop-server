import mongoose from "mongoose";

let connectionPromise: Promise<typeof mongoose> | null = null;

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return mongoose;
    }

    if (!connectionPromise) {
        connectionPromise = mongoose
            .connect(process.env.MONGODB_ATLAS as string)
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