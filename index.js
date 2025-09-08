const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const stripe = require('stripe')(process.env.PAYMENT_GATEWAY_KEY);

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors({
    origin: ['http://localhost:5173'],
    credentials: true
}));
app.use(express.json());

// MongoDB URI
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.ooud62c.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// MongoDB connection
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    },
});

async function run() {
    try {
        await client.connect();

        const db = client.db("parcelDB");
        const parcelsCollection = db.collection("parcels");
        const paymentsCollection = db.collection("payments");

        // Test route
        app.get("/", (req, res) => {
            res.send("Parcel Server is Running 🚀");
        });

        // Get parcels (optionally by email)
        app.get("/parcels", async (req, res) => {
            try {
                const email = req.query.email;
                const query = email ? { userEmail: email } : {};
                const parcels = await parcelsCollection.find(query)
                    .sort({ creation_date: -1 })
                    .toArray();
                res.send(parcels);
            } catch (error) {
                console.error('Error fetching parcels:', error);
                res.status(500).send({ message: 'Failed to get parcels' });
            }
        });

        // Get latest 5 parcels
        app.get("/parcels/latest", async (req, res) => {
            try {
                const parcels = await parcelsCollection.find()
                    .sort({ creation_date: -1 })
                    .limit(5)
                    .toArray();
                res.send(parcels);
            } catch (error) {
                console.error('Error fetching latest parcels:', error);
                res.status(500).send({ message: 'Failed to get latest parcels' });
            }
        });

        // Get single parcel by ID
        app.get("/parcels/:id", async (req, res) => {
            try {
                const id = req.params.id;
                const parcel = await parcelsCollection.findOne({ _id: new ObjectId(id) });
                if (!parcel) return res.status(404).json({ success: false, message: "Parcel not found" });
                res.status(200).json({ success: true, data: parcel });
            } catch (error) {
                console.error("Error fetching parcel:", error);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        // Create a parcel
        app.post("/parcels", async (req, res) => {
            try {
                const parcel = { ...req.body, creation_date: new Date(), payment_status: 'pending' };
                const result = await parcelsCollection.insertOne(parcel);
                res.status(201).send(result);
            } catch (error) {
                console.error('Error creating parcel:', error);
                res.status(500).send({ message: 'Failed to create parcel' });
            }
        });

        // Delete a parcel by ID
        app.delete("/parcels/:id", async (req, res) => {
            try {
                const id = req.params.id;
                const result = await parcelsCollection.deleteOne({ _id: new ObjectId(id) });
                if (result.deletedCount === 1) {
                    res.status(200).send({ success: true, message: "Parcel deleted successfully" });
                } else {
                    res.status(404).send({ success: false, message: "Parcel not found" });
                }
            } catch (error) {
                console.error(error);
                res.status(500).send({ success: false, message: "Internal Server Error" });
            }
        });

        // Payment Intent
        app.post('/create-payment-intent', async (req, res) => {
            try {
                const { amount } = req.body;
                const paymentIntent = await stripe.paymentIntents.create({
                    amount,
                    currency: 'usd',
                    payment_method_types: ['card'],
                });
                res.send({ clientSecret: paymentIntent.client_secret });
            } catch (error) {
                console.error('Payment Intent Error:', error);
                res.status(500).send({ error: error.message });
            }
        });

        // Get payments by email
        app.get("/payments", async (req, res) => {
            try {
                const { email } = req.query;
                if (!email) return res.status(400).json({ message: "Email is required" });
                const history = await paymentsCollection.find({ userEmail: email })
                    .sort({ paid_at: -1 })
                    .toArray();
                res.send(history);
            } catch (error) {
                console.error("Error fetching payment history:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        // Record payment and auto-update parcel
        app.post('/payments', async (req, res) => {
            try {
                const { parcelId, email, amount, paymentMethod, transactionId } = req.body;

                // Update parcel payment status
                const updateResult = await parcelsCollection.updateOne(
                    { _id: new ObjectId(parcelId) },
                    { $set: { payment_status: 'paid' } }
                );

                if (updateResult.modifiedCount === 0) {
                    return res.status(404).send({ message: 'Parcel not found or already paid' });
                }

                // Insert payment record
                const paymentDoc = {
                    parcelId,
                    userEmail: email,
                    amount,
                    paymentMethod,
                    transactionId,
                    paid_at: new Date(),
                };

                const paymentResult = await paymentsCollection.insertOne(paymentDoc);

                res.status(201).send({
                    message: 'Payment recorded and parcel marked as paid',
                    insertedId: paymentResult.insertedId,
                });

            } catch (error) {
                console.error('Payment processing failed:', error);
                res.status(500).send({ message: 'Internal Server Error', error: error.message });
            }
        });

        console.log("✅ MongoDB Connected Successfully!");
    } catch (err) {
        console.error("❌ MongoDB connection error:", err);
    }
}

run().catch(console.dir);

app.listen(port, () => {
    console.log(`🚀 Server running on port ${port}`);
});
