<?php

declare(strict_types=1);

namespace Fernway\CourierQueue;

final class Flags
{
    private const DURABLE = 0b1000;

    private const ATTEMPTS = 0b0111;

    public static function pack(int $attempts, bool $durable): int
    {
        return ($attempts & self::ATTEMPTS) | ($durable ? self::DURABLE : 0);
    }

    public static function attempts(int $flags): int
    {
        return $flags & self::ATTEMPTS;
    }

    public static function durable(int $flags): bool
    {
        return ($flags & self::DURABLE) !== 0;
    }
}
