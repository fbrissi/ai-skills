<?php

declare(strict_types=1);

namespace Acme\Orders;

final readonly class OrderPlaced
{
    public const NAME = 'orders.placed';

    public function __construct(
        public int $orderId,
        public int $customerId,
        public int $totalCents,
    ) {
    }

    /** @return array<string, int> */
    public function payload(): array
    {
        return [
            'order_id' => $this->orderId,
            'customer_id' => $this->customerId,
            'total_cents' => $this->totalCents,
        ];
    }
}
