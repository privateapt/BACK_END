/**
 * Chat Routes
 * Handle AI chat interactions
 */

const express = require('express');
const { verifyApiKey } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { generateAIResponse } = require('../services/geminiService');
const { deductCredits, logUserRequest } = require('../services/userService');

const router = express.Router();

/**
 * POST /api/chat
 * Send a message to AI and get response
 */
router.post('/', verifyApiKey, asyncHandler(async (req, res) => {
    const { message, enableGoogleSearch = false, model } = req.body;
    const startTime = Date.now();

    try {
        // Generate AI response (now returns token counts and cost)
        const aiResponseData = await generateAIResponse(message, { enableGoogleSearch, model });

        // Use token-based pricing instead of word-based
        const creditsToDeduct = aiResponseData.cost;

        // Deduct credits from user
        const updatedUser = await deductCredits(req.user.uid, creditsToDeduct);

        // Log the request for analytics
        const requestId = await logUserRequest(req.user.uid, {
            message,
            responseLength: aiResponseData.response.length,
            responseTime: aiResponseData.responseTime,
            creditsUsed: creditsToDeduct,
            model: aiResponseData.model,
            inputTokens: aiResponseData.inputTokens,
            outputTokens: aiResponseData.outputTokens,
            totalTokens: aiResponseData.totalTokens,
            ip: req.ip,
            userAgent: req.get('User-Agent')
        });

        const totalTime = Date.now() - startTime;

        // Send success response
        res.json({
            success: true,
            response: aiResponseData.response,
            credits_remaining: parseFloat(updatedUser.credits.toFixed(3)),
            credits_used: parseFloat(creditsToDeduct.toFixed(3)),
            request_id: requestId,
            response_time_ms: aiResponseData.responseTime,
            total_time_ms: totalTime,
            model: aiResponseData.model,
            token_usage: {
                input: aiResponseData.inputTokens,
                output: aiResponseData.outputTokens,
                total: aiResponseData.totalTokens
            },
            timestamp: aiResponseData.timestamp
        });

        console.log(`💬 Chat request completed in ${totalTime}ms using ${aiResponseData.model}`);
    } catch (error) {
        console.error('Chat route error:', error);
        throw error; // Will be handled by error middleware
    }
}));

/**
 * GET /api/chat/models
 * Get available AI models information
 */
router.get('/models', asyncHandler(async (req, res) => {
    const { MODELS, DEFAULT_MODEL } = require('../config/gemini');

    const modelsArray = Object.entries(MODELS).map(([key, config]) => ({
        id: key,
        name: key,
        real_name: config.realName,
        description: config.features.join(', '),
        max_tokens: config.maxTokens,
        features: config.features,
        pricing: {
            input: typeof config.pricing.input === 'object' ?
                { standard: config.pricing.input.standard, highVolume: config.pricing.input.highVolume } :
                config.pricing.input,
            output: typeof config.pricing.output === 'object' ?
                { standard: config.pricing.output.standard, highVolume: config.pricing.output.highVolume } :
                config.pricing.output,
            unit: 'LKR per 1M tokens',
            threshold: config.pricing.threshold || null
        }
    }));

    res.json({
        success: true,
        models: modelsArray,
        default_model: DEFAULT_MODEL
    });
}));

module.exports = router;
