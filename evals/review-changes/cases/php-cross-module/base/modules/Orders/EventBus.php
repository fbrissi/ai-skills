<?php

declare(strict_types=1);

namespace Acme\Orders;

interface EventBus
{
    /** @param array<string, int> $payload */
    public function publish(string $name, array $payload): void;
}
