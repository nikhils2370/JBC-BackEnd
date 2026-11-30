const mongoose = require("mongoose");

const counterSchema = new mongoose.Schema({
  _id: {
    type: String,
    required: true,
  },
  seq: {
    type: Number,
    default: 0,
    min: 0,
  },
});

module.exports =
  mongoose.models.Counter || mongoose.model("Counter", counterSchema);
