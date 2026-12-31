<?php

declare(strict_types=1);

namespace Fernway\CourierQueue;

final class Worker
{
    /** @param callable(string, string): bool $deliver */
    public function handle(Envelope $envelope, callable $deliver): bool
    {
        $left = Flags::attempts($envelope->flags);

        while ($left-- > 0) {
            if ($deliver($envelope->target, $envelope->body)) {
                return true;
            }
        }

        return false;
    }
}
