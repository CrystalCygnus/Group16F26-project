async function calculateDrivingScore(pool, tripId) {
    const [points] = await pool.execute(`
        SELECT speed, acceleration FROM tripdata
        WHERE trip_id = ? ORDER BY recorded_at, data_id
    `, [tripId]);

    if (!points.length) throw new Error('Trip not found.');

    let score = 100;
    let speeding_events = 0;
    let hard_acceleration_events = 0;
    let hard_braking_events = 0;

    for (let i = 0; i < points.length; i++) {
        if (points[i].speed > 110) speeding_events++;
        if (points[i].acceleration > 20) hard_acceleration_events++;
        if (points[i].acceleration < -20) hard_braking_events++;
    }
    
    // Depends on how fast samples are sampled, expected that the period is somewhat slow
    score -= speeding_events * 0.25;
    score -= hard_acceleration_events * 5;
    score -= hard_braking_events * 2;
    score = Math.max(0, score);
    const calculated_date = new Date().toISOString();

    return {
        tripId: tripId,
        score_value: score,
        speeding_events: speeding_events,
        hard_acceleration_events: hard_acceleration_events,
        hard_braking_events: hard_braking_events,
        calculated_at: calculated_date,
    };
}

module.exports = { calculateDrivingScore };
