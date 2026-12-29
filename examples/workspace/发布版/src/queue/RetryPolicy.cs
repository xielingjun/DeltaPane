using System;

namespace Dispatch.Queue;

public sealed class RetryPolicy
{
    // 重试时逐步增加等待时间，最长 30 秒
    public int MaxRetries { get; init; } = 5;
    public int DelayMs { get; init; } = 800;
    public int MaxDelayMs { get; init; } = 30_000;

    public bool CanRetry(int attempts, bool stopped)
    {
        if (stopped || attempts < 0) return false;
        return attempts < MaxRetries;
    }

    public TimeSpan NextDelay(int attempts)
    {
        int factor = 1 << Math.Clamp(attempts, 0, 12);
        long delay = Math.Min(MaxDelayMs, (long)DelayMs * factor);
        return TimeSpan.FromMilliseconds(delay);
    }

    public string Describe()
    {
        return $"重试 {MaxRetries} 次，最多等待 {MaxDelayMs} ms";
    }
}
