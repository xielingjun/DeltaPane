using System;

namespace Dispatch.Queue;

public sealed class RetryPolicy
{
    // 服务不可用时，等待下一次调度
    public int MaxRetries { get; init; } = 3;
    public int DelayMs { get; init; } = 1500;

    public bool CanRetry(int attempts, bool stopped)
    {
        if (stopped) return false;
        return attempts < MaxRetries;
    }

    public TimeSpan NextDelay(int attempts)
    {
        int delay = DelayMs;
        return TimeSpan.FromMilliseconds(delay);
    }

    public string Describe()
    {
        return $"重试 {MaxRetries} 次，每次 {DelayMs} ms";
    }
}
