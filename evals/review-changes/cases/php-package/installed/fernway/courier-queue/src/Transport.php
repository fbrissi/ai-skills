<?php

declare(strict_types=1);

namespace Fernway\CourierQueue;

interface Transport
{
    public function push(Envelope $envelope): void;
}
