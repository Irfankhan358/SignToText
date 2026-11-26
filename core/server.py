"""
server.py
A minimal Flask bridge between the website's webcam feed and the ML prediction engine.

This is the ONLY file that bridges website ↔ core.
All ML logic lives in predict.py — this file only handles HTTP routing.

Usage:
    python3 core/server.py

Endpoints:
    POST /predict   — accepts base64 image, returns predicted letter
    GET  /health    — confirms the server is running
"""

import sys
import os

# Ensure relative imports work from project root
sys.path.insert(0, os.path.dirname(__file__))

from flask import Flask, request, jsonify
from flask_cors import CORS
from predict import predict_from_base64

app = Flask(__name__)
CORS(app)  # Allow requests from the local website file


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "running"}), 200


@app.route("/predict", methods=["POST"])
def predict():
    data = request.get_json()

    if not data or "image" not in data:
        return jsonify({"success": False, "error": "No image field in request body"}), 400

    try:
        result = predict_from_base64(data["image"])
        return jsonify(result), 200
    except FileNotFoundError as e:
        return jsonify({"success": False, "error": str(e)}), 503
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500


if __name__ == "__main__":
    print("[INFO] Starting SignToText inference server on http://127.0.0.1:5000")
    print("[INFO] Press Ctrl+C to stop\n")
    app.run(host="127.0.0.1", port=5000, debug=False)
