<?php

declare(strict_types=1);

namespace Acme\Loyalty;

interface Account
{
    public function credit(int $points, int $orderId): void;
}
